/// <reference types="audioworklet" />
import { downmix } from './resample.js';

/** Samples per message: about 43 ms at 48 kHz. */
const BLOCK_SIZE = 2_048;

/** Sends microphone audio to the page as mono blocks. Any message to it asks for the remainder. */
class PCMCapture extends AudioWorkletProcessor {
  #block = new Float32Array(BLOCK_SIZE);
  #filled = 0;
  #stopped = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.#stopped = true;
      this.#send();
      this.port.postMessage(null);
    };
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.#stopped) return false;
    const samples = downmix(inputs[0] ?? []);
    let offset = 0;
    while (offset < samples.length) {
      const part = samples.subarray(offset, offset + BLOCK_SIZE - this.#filled);
      this.#block.set(part, this.#filled);
      this.#filled += part.length;
      offset += part.length;
      if (this.#filled === BLOCK_SIZE) this.#send();
    }
    return true;
  }

  #send(): void {
    if (this.#filled === 0) return;
    const block = this.#block.slice(0, this.#filled);
    this.port.postMessage(block, [block.buffer]);
    this.#filled = 0;
  }
}

registerProcessor('tinyasr-pcm-capture', PCMCapture);
