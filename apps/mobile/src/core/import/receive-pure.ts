/** The staging UUID isn't part of the sender's path (used for playlist matching). */
export function receivedPath(path: string) {
  return path.slice(path.indexOf('/') + 1);
}
