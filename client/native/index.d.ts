// Types for riftnet-native.node (client/native/src/lib.rs).
export interface NativeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function sharePlayStart(onRevoked: (err: Error | null, why: string) => void): void;
export function sharePlayStop(): void;
export function sharePlaySupported(): boolean;
export function sharePlaySuggest(
  monitors: NativeRect[],
  width: number,
  height: number,
): number | null;
export function sharePlayApprove(
  controllerId: string,
  requestId: string,
  monitor: NativeRect,
): void;
export function sharePlayArm(
  grantId: string,
  controllerId: string,
  requestId: string,
): Promise<void>;
export function sharePlayInput(
  sender: string,
  grantId: string,
  lossy: boolean,
  event: unknown,
): boolean;
export function voiceShortcutSet(
  key: string | null,
  onKey: (err: Error | null, event: [key: string, pressed: boolean]) => void,
): void;
export function windowsCaptureSupported(): boolean;
export function setCaptureTiming(active: boolean): boolean;
export function corePing(): Buffer;
