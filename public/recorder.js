const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']

export function captureFormat() {
  return formats.find(type => globalThis.MediaRecorder?.isTypeSupported(type))
}

export async function capture({ context, format, signal, level, complete, failed, started }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  const chunks = []
  let recorder, source, timer, began
  function close() {
    clearInterval(timer)
    signal.removeEventListener('abort', abort)
    source?.disconnect()
    stream.getTracks().forEach(track => track.stop())
    level(0)
  }
  function abort() {
    if (recorder?.state === 'recording') recorder.stop()
    close()
  }
  if (signal.aborted) {
    close()
    return
  }
  try {
    recorder = new MediaRecorder(stream, { mimeType: format })
    let heard = false
    let lastSound = 0
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onstop = () => {
      close()
      if (!signal.aborted) complete(new Blob(chunks, { type: recorder.mimeType || format }), performance.now() - began)
    }
    recorder.onerror = () => {
      close()
      if (!signal.aborted) failed()
    }
    signal.addEventListener('abort', abort, { once: true })
    recorder.start()
    began = performance.now()
    started(() => {
      if (recorder.state === 'recording') recorder.stop()
    })
    let analyser
    if (context?.state === 'running') {
      analyser = context.createAnalyser()
      source = context.createMediaStreamSource(stream)
      source.connect(analyser)
    }
    const samples = new Float32Array(analyser?.fftSize ?? 0)
    timer = setInterval(() => {
      const elapsed = performance.now() - began
      if (analyser) {
        analyser.getFloatTimeDomainData(samples)
        const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
        level(Math.min(1, rms * 8))
        if (rms > 0.018) {
          heard = true
          lastSound = elapsed
        }
      }
      if ((heard && elapsed - lastSound > 1400) || elapsed >= 15000) {
        if (recorder.state === 'recording') recorder.stop()
      }
    }, 80)
  } catch (error) {
    abort()
    throw error
  }
}
