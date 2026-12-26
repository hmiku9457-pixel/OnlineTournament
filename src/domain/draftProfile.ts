// Account drafts and recovery data stay on this device, isolated per login.
let suffix = '';
export function setDraftOwner(owner: string | null) {
  suffix = owner ? ':' + owner : '';
}
export function draftKey(key: string) {
  return key + suffix;
}
