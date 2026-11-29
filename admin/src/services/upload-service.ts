import type { GeoPoint } from "@/types/models";

export type PrivateAudioUploadRequest = {
  surveyId: string;
  recording: Blob;
  fileName: string;
};

export type PrivateAudioUploadResult = {
  storagePath: string;
  contentType: string;
};

export async function requestCurrentLocation(): Promise<GeoPoint> {
  if (typeof window === "undefined" || !navigator.geolocation) {
    throw new Error("This browser does not support location access.");
  }
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  if (!window.isSecureContext && !isLocalhost) {
    throw new Error("Location access requires HTTPS or localhost.");
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracyM: Number.isFinite(coords.accuracy) ? coords.accuracy : null,
      }),
      (error) => {
        const messages: Record<number, string> = {
          1: "Location permission was denied. You can continue without GPS.",
          2: "Your location could not be determined. Try again or continue without GPS.",
          3: "The location request timed out. Try again or continue without GPS.",
        };
        reject(new Error(messages[error.code] ?? "Could not read the current location."));
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    );
  });
}

export async function requestMicrophoneStream(): Promise<MediaStream> {
  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support microphone recording.");
  }
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  if (!window.isSecureContext && !isLocalhost) {
    throw new Error("Microphone access requires HTTPS or localhost.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      throw new Error("Microphone permission was denied. You can continue without audio.");
    }
    if (error instanceof DOMException && error.name === "NotFoundError") {
      throw new Error("No microphone was found. You can continue without audio.");
    }
    throw new Error("The microphone could not be opened. Check browser permissions and try again.");
  }
}

export function preferredAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
    .find((type) => MediaRecorder.isTypeSupported(type));
  return supported ?? "";
}

export async function uploadPrivateAudio(
  request: PrivateAudioUploadRequest,
): Promise<PrivateAudioUploadResult> {
  if (!request.recording.size) throw new Error("Cannot upload an empty recording.");
  throw new Error(
    "Private audio upload is not connected in Phase 1. The recording remains in this browser session only.",
  );
}
