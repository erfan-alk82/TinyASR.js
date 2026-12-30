# Performance

The real-time factor (RTF) is processing time divided by audio duration. Below 1 is faster than real time.

## Measurements

One computer, one short clip per language, one run each. Treat these as an indication, not a
benchmark. Machine: Intel(R) Core(TM) i7-6700K CPU @ 4.00GHz, Windows 11. Engine commit `c2e03f2`, model `en-fa`.

| Where      | Mode      | Engine build | Audio           | RTF  |
| ---------- | --------- | ------------ | --------------- | ---- |
| Node.js 26 | Recording | relaxed SIMD | English, 10.1 s | 0.26 |
| Node.js 26 | Recording | SIMD         | English, 10.1 s | 0.41 |
| Node.js 26 | Recording | relaxed SIMD | Persian, 11.2 s | 0.30 |
| Node.js 26 | Recording | SIMD         | Persian, 11.2 s | 0.40 |
| Node.js 26 | Streaming | relaxed SIMD | Persian, 11.2 s | 0.79 |
| Node.js 26 | Streaming | SIMD         | Persian, 11.2 s | 0.77 |
| Chromium   | Recording | relaxed SIMD | Persian, 11.2 s | 0.22 |

Streaming costs more because the current sentence is decoded again and again. The engine does that less often
on slow devices, so the streaming factor says little about whether a device keeps up. The longest single
streaming step in these runs was 2.3 s.

Loading an engine took 0.3 to 0.4 s without the download. It used 82 MiB of WebAssembly memory with a model.

Not measured yet: phones, long recordings, Firefox and Safari, and accuracy on a full test set.

## Measure it yourself

Open the playground (`npm run dev`), transcribe a file, and read the real-time factor under Diagnostics.
When you report a result, include the device, browser version, model id and audio duration.

## Tips

- Create the engine before the user needs it, for example when a dictation screen opens.
- Keep one engine and reuse it. Creating one per recording repeats the start-up.
- If live recognition is too slow on a device, record first and transcribe the recording.
