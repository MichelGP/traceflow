class TapProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.port.onmessage = (e) => {
      if (e.data === 'start') this.active = true;
      if (e.data === 'stop') this.active = false;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (input && output) {
      for (let ch = 0; ch < output.length; ch++) {
        const inCh = input[ch] || input[0];
        if (inCh) output[ch].set(inCh);
      }
      if (this.active && input[0]) {
        const left = new Float32Array(input[0]);
        const right = new Float32Array(input[1] || input[0]);
        this.port.postMessage({ left, right }, [left.buffer, right.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('orbital-tap-processor', TapProcessor);
