import QRCode from 'qrcode';

export function renderQrToken(tokenId: string, size: number) {
  return QRCode.toString(tokenId, {
    type: 'svg',
    width: size,
    margin: 4,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
}

export function scanQrToken(video: HTMLVideoElement, onToken: (token: string) => void, onError: (message: string) => void) {
  let stopped = false;
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS or localhost.');
    const { default: decode } = await import('jsqr');
    if (stopped) return;
    const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
    if (stopped) {
      camera.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = camera;
    video.srcObject = stream;
    await video.play();
    if (stopped) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Camera frames are unavailable.');

    function scan() {
      if (stopped || !context) return;
      if (video.videoWidth && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const result = decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' });
        if (result?.data) {
          stop();
          onToken(result.data);
          return;
        }
      }
      timer = setTimeout(scan, 130);
    }
    scan();
  }

  void start().catch((error: unknown) => {
    if (stopped) return;
    stop();
    onError(error instanceof Error ? error.message : 'Unable to open the camera.');
  });
  return stop;
}
