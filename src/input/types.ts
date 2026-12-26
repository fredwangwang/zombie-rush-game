export type DeviceId = 'kbm' | 'kbLeft' | 'kbRight' | `gamepad:${number}`;

export function isGamepadDevice(d: DeviceId): d is `gamepad:${number}` {
  return d.startsWith('gamepad:');
}

export function gamepadIndexOf(d: DeviceId): number {
  return Number(d.slice('gamepad:'.length));
}

export function deviceNeedsAimAssist(d: DeviceId): boolean {
  return d !== 'kbm';
}
