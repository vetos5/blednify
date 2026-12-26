# Discord status

Shows the song your phone plays in Blednify as “Listening to” on your Discord profile.

Discord only takes a status from a program on the computer where it is open. Phone apps that do it anyway log in with your
own account token, which Discord forbids and can ban you for. So this is a small program for your computer: it asks your
Blednify server what is playing and passes it to Discord over Discord’s local socket. It never sees a Discord login.

You need a Blednify server newer than 0.2.2, Discord on the computer (not in the browser), and [Node.js](https://nodejs.org) 20 or newer.

1. **Once:** open the [Discord developer portal](https://discord.com/developers/applications), press **New Application** and name it
   `Blednify`. That name is what the status shows. Copy its **Application ID**; it isn’t a secret.
2. **In the app:** Settings → Stats and scrobbling → Discord. Turn on **Discord status** and send the code to your computer.
3. **On the computer:** download [`blednify-discord.mjs`](blednify-discord.mjs) and run

   ```sh
   node blednify-discord.mjs "https://music.example.com#…" --app-id 123456789012345678
   ```

The code and the id are saved (`~/.config/blednify-discord.json`, on Windows `%APPDATA%\blednify-discord.json`), so afterwards
`node blednify-discord.mjs` is enough. Several devices: give all their codes; the first one that plays is shown.
Discord has to be allowed to show it: Settings → Activity Privacy.

## Privacy

- Nothing is sent until you turn the setting on. Then the app tells **your** server the title, artist, album, length and position.
- The server keeps only the current song, in memory. It isn’t in the database, the log or a backup.
- The code opens nothing but that one song: no library, no playback control. Turn the switch off and on to replace it.
- Discord, and whoever can see your profile there, gets the title, artist and position. Covers aren’t sent, because Discord
  would need your server’s public address for them.
