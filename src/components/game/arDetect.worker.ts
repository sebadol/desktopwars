import { MARKER_DICTIONARY } from "../../game/markers";
import { AR } from "../../vendor/aruco/aruco.js";

/**
 * Searches camera pictures for the laptops' tracking squares off the main thread, so the phone
 * keeps drawing smoothly while a picture is being searched.
 */
type Job = { width: number; height: number; buffer: ArrayBuffer };
export type Found = { id: number; corners: { x: number; y: number }[] }[];

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(message: { found: Found }): void;
};
const detector = new AR.Detector({ dictionaryName: MARKER_DICTIONARY, maxHammingDistance: 2 });

scope.onmessage = (e) => {
  const { width, height, buffer } = e.data;
  let found: Found = [];
  try {
    found = detector
      .detect({ width, height, data: new Uint8ClampedArray(buffer) })
      .map((m) => ({ id: m.id, corners: m.corners.map((c) => ({ x: c.x, y: c.y })) }));
  } catch {
    // A picture the detector chokes on counts as "nothing seen".
  }
  scope.postMessage({ found });
};
