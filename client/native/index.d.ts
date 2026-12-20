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
export interface CaptureFrame {
  ended: boolean;
  slot: number;
  handle: Buffer;
  width: number;
  height: number;
  timestamp: number;
}
export function captureStart(
  target: {
    window?: string;
    monitor?: NativeRect;
    vendorId: number;
    deviceId: number;
    fps: number;
  },
  onFrame: (err: Error | null, frame: CaptureFrame) => void,
): void;
export function captureRelease(slot: number): void;
export function captureStop(): void;
export function graphicsCards(): string[];
export function padDriverInstalled(): boolean;
export function padDriverInstall(
  helperArgs: string,
): Promise<"ready" | "declined" | "restart_needed">;
export function padDriverInstallElevated(): number;
export function padTest(): Promise<{ slots: number[]; medianMs: number; worstMs: number }>;
export function corePing(): Buffer;
