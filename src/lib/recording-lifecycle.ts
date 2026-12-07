let stop: (() => Promise<void>) | undefined;
export function registerRecordingStop(handler: () => Promise<void>) {
  stop = handler;
}
export async function stopActiveRecording() {
  await stop?.();
}
