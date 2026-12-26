import { decodeCard } from "./card";
import { MAX_PAYLOAD_SIZE } from "./card-media";

export function readOwnCardLink(input: string, origin: string) {
  const value = input.trim();
  const prefix = origin + "/#";
  if (!value.startsWith(prefix) || value.length > prefix.length + MAX_PAYLOAD_SIZE) return null;
  return decodeCard(value.slice(prefix.length));
}
