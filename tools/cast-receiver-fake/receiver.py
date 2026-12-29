#!/usr/bin/env python3
"""Isolated CASTV2 TLS receiver and HTTP Range fixture."""
import argparse
import http.server
import json
import socketserver
import ssl
import struct
import threading
import time
import urllib.request
from urllib.parse import urlsplit

CONNECTION = "urn:x-cast:com.google.cast.tp.connection"
HEARTBEAT = "urn:x-cast:com.google.cast.tp.heartbeat"
RECEIVER = "urn:x-cast:com.google.cast.receiver"
MEDIA = "urn:x-cast:com.google.cast.media"


def varint(number):
    data = bytearray()
    while number > 127:
        data.append(128 | (number & 127))
        number >>= 7
    data.append(number)
    return bytes(data)


def frame(source, target, namespace, message):
    def field(tag, value):
        data = value.encode()
        return bytes([tag * 8 + 2]) + varint(len(data)) + data
    data = (b"\x08\x00" + field(2, source) + field(3, target) + field(4, namespace)
            + b"\x28\x00" + field(6, json.dumps(message, separators=(",", ":"))))
    return struct.pack(">I", len(data)) + data


def decode(data):
    offset = 0

    def read():
        nonlocal offset
        value = 0
        for shift in range(0, 35, 7):
            byte = data[offset]
            offset += 1
            value |= (byte & 127) << shift
            if byte < 128:
                return value
        raise ValueError("Invalid varint")

    fields = {}
    while offset < len(data):
        tag = read()
        if tag & 7 == 0:
            fields[tag >> 3] = read()
        elif tag & 7 == 2:
            size = read()
            fields[tag >> 3] = data[offset:offset + size].decode()
            offset += size
        else:
            raise ValueError("Unsupported field")
    return fields[2], fields[3], fields[4], json.loads(fields[6])


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        return None


class Receiver:
    def __init__(self, origins, relay_host, load_delay=0):
        self.origins = origins
        self.load_delay = load_delay
        self.pending = None
        self.ready_at = 0
        self.relay_host = relay_host
        self.http = urllib.request.build_opener(NoRedirect)
        self.volume = 0.6
        self.app_id = None
        self.media = None
        self.session = 0
        self.item = 0
        self.queue = []
        self.state = "IDLE"
        self.reason = None
        self.position = 0
        self.changed = time.monotonic()
        self.flags = set()
        self.downloads = 0
        self.pings = 0

    def fetch(self, media):
        url = media["contentId"]
        parsed = urlsplit(url)
        relay = self.relay_host and parsed.scheme == "http" and parsed.hostname == self.relay_host and not parsed.query
        if f"{parsed.scheme}://{parsed.netloc}" not in self.origins and not relay:
            raise ValueError("Media origin was not allowed")
        for start, end in [(0, 31), (128, 191)]:
            request = urllib.request.Request(url, headers={"Range": f"bytes={start}-{end}"})
            with self.http.open(request, timeout=3) as reply:
                if reply.status != 206 or not reply.headers["Content-Range"].startswith(f"bytes {start}-{end}/"):
                    raise ValueError("Media source did not honor Range")
                if len(reply.read()) != end - start + 1:
                    raise ValueError("Media source returned a truncated range")
        with self.http.open(url, timeout=3) as reply:
            while reply.read(65536):
                pass
        self.downloads += 1

    def receiver_status(self):
        return {"type": "RECEIVER_STATUS", "status": {
            "volume": {"level": self.volume, "muted": False},
            "applications": ([{"appId": self.app_id, "sessionId": "fake-session", "transportId": "fake-app"}]
                             if self.app_id else []),
        }}

    def media_status(self):
        if self.pending:
            # As Google TVs do: IDLE all the while, with the reason the song before ended.
            return {"type": "MEDIA_STATUS", "status": [{
                "mediaSessionId": self.session, "playerState": "IDLE", "currentTime": 0,
                "extendedStatus": {"playerState": "LOADING", "media": self.pending[0]},
                **({"idleReason": "INTERRUPTED"} if self.media else {}),
            }]}
        if not self.media:
            return {"type": "MEDIA_STATUS", "status": []}
        return {"type": "MEDIA_STATUS", "status": [{
            "mediaSessionId": self.session, "currentItemId": self.item,
            "currentTime": self.position, "playerState": "BUFFERING" if "stall" in self.flags else self.state,
            "media": self.media, "items": [{"itemId": self.item, "media": self.media}] + self.queue,
            **({"idleReason": self.reason} if self.reason else {}),
        }]}

    def handle(self, channel, message):
        op = message["type"]
        if channel == RECEIVER:
            if op == "LAUNCH":
                self.app_id = message["appId"]
            elif op == "SET_VOLUME":
                self.volume = message["volume"]["level"]
            elif op == "STOP":
                # Closing the app drops what it plays and what it was still loading.
                self.app_id = None
                self.media = self.pending = None
                self.state = "IDLE"
                self.queue.clear()
            return self.receiver_status()
        now = time.monotonic()
        if self.pending and now >= self.ready_at:
            self.media, self.position, autoplay = self.pending
            self.pending = None
            self.state, self.reason = ("IDLE", "ERROR") if "fail" in self.flags else ("PLAYING" if autoplay else "PAUSED", None)
            self.flags.discard("fail")
            self.changed = now
        if self.pending and op in {"PLAY", "PAUSE", "SEEK", "QUEUE_INSERT", "QUEUE_REMOVE"}:
            return {"type": "INVALID_PLAYER_STATE"}
        if self.state == "PLAYING" and "stall" not in self.flags:
            self.position += now - self.changed
            if self.position >= self.media["duration"]:
                if self.queue:
                    item = self.queue.pop(0)
                    self.media, self.item, self.position = item["media"], item["itemId"], 0
                else:
                    self.state, self.reason = "IDLE", "FINISHED"
        self.changed = now
        if op == "LOAD":
            self.fetch(message["media"])
            delay = 4 if "slow" in self.flags else self.load_delay
            self.flags.discard("slow")
            if delay:
                self.pending = message["media"], message.get("currentTime", 0), message.get("autoplay")
                self.ready_at = now + delay
                self.state = "IDLE"
                self.session += 1
                self.item += 1
                self.queue.clear()
                return self.media_status()
            self.media = message["media"]
            self.position = message.get("currentTime", 0)
            self.state = "PLAYING" if message.get("autoplay") else "PAUSED"
            self.reason = None
            self.session += 1
            self.item += 1
            self.queue.clear()
        elif op == "QUEUE_INSERT":
            for item in message["items"]:
                self.fetch(item["media"])
                self.queue.append({"itemId": self.item + len(self.queue) + 1, "media": item["media"]})
        elif op == "QUEUE_REMOVE":
            self.queue = [item for item in self.queue if item["itemId"] not in message["itemIds"]]
        elif op == "PLAY":
            self.state = "PLAYING"
        elif op == "PAUSE":
            self.state = "PAUSED"
        elif op == "SEEK":
            self.position = message["currentTime"]
        elif op == "STOP":
            self.state, self.reason = "IDLE", "CANCELLED"
        return self.media_status()


class CastHandler(socketserver.StreamRequestHandler):
    def handle(self):
        receiver = self.server.receiver
        while True:
            prefix = self.rfile.read(4)
            if len(prefix) != 4 or "drop" in receiver.flags:
                receiver.flags.discard("drop")
                return
            size, = struct.unpack(">I", prefix)
            if not 0 < size <= 262144:
                return
            source, target, channel, message = decode(self.rfile.read(size))
            if "close" in receiver.flags:
                receiver.flags.discard("close")
                receiver.app_id = None
                self.wfile.write(frame("receiver-0", source, RECEIVER, receiver.receiver_status()))
            if "takeover" in receiver.flags and receiver.media:
                receiver.flags.discard("takeover")
                receiver.media = {**receiver.media, "contentId": "other-sender", "customData": {}}
                receiver.session += 1
                self.wfile.write(frame("fake-app", source, MEDIA, receiver.media_status()))
            if channel == CONNECTION:
                continue
            if channel == HEARTBEAT:
                if message["type"] != "PING":
                    continue
                receiver.pings += 1
                response = {"type": "PONG"}
            else:
                try:
                    response = receiver.handle(channel, message)
                except (OSError, ValueError) as error:
                    print(f"Cast fixture fetch failed: {error}", flush=True)
                    response = {"type": "LOAD_FAILED"}
                response["requestId"] = message.get("requestId", 0)
            self.wfile.write(frame(target, source, channel, response))


class HttpHandler(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        flag = self.path.removeprefix("/")
        if flag not in {"drop", "stall", "unstall", "takeover", "close", "fail", "slow"}:
            return self.send_error(404)
        if flag == "unstall":
            self.server.receiver.flags.discard("stall")
        else:
            self.server.receiver.flags.add(flag)
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path == "/stats":
            data = json.dumps({"downloads": self.server.receiver.downloads, "pings": self.server.receiver.pings}).encode()
            self.send_response(200)
        elif self.path.startswith("/fixture/"):
            fixture = bytes(range(256)) * 16
            header = self.headers.get("Range")
            if header:
                start, end = map(int, header.removeprefix("bytes=").split("-"))
                data = fixture[start:end + 1]
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{end}/{len(fixture)}")
            else:
                data = fixture
                self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
        else:
            return self.send_error(404)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class TLSServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def get_request(self):
        client, address = super().get_request()
        client.settimeout(40)
        try:
            return self.tls.wrap_socket(client, server_side=True), address
        except OSError:
            client.close()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8009)
    parser.add_argument("--http-port", type=int, default=8010)
    parser.add_argument("--cert", required=True)
    parser.add_argument("--key", required=True)
    parser.add_argument("--allow-origin", action="append", default=[])
    parser.add_argument("--relay-host", help="Allow the isolated Android peer's HTTP relay address")
    parser.add_argument("--load-delay", type=float, default=0, help="Seconds a song stays IDLE and loading, as on Google TVs")
    args = parser.parse_args()
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(args.cert, args.key)
    origins = [f"http://127.0.0.1:{args.http_port}"] + args.allow_origin
    with TLSServer((args.bind, args.port), CastHandler) as server, \
            http.server.ThreadingHTTPServer(("127.0.0.1", args.http_port), HttpHandler) as httpd:
        server.tls = tls
        server.receiver = httpd.receiver = Receiver(origins, args.relay_host, args.load_delay)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        print(f"Fake Cast receiver listening on {args.bind}:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
