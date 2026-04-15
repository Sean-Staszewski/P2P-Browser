export function chooseNextHost(peerIds: string[], currentHostId: string): string | null {
  const sorted = [...peerIds].sort();
  const filtered = sorted.filter((id) => id !== currentHostId);
  return filtered[0] ?? null;
}
