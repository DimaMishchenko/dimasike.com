// Only the compressed attribute is copied into the worker. Transfer the
// decoded buffer straight back to GLTFLoader without cloning it again.
import { MeshoptDecoder } from './meshopt.js';

self.onmessage = async ({ data: { id, args } }) => {
  try {
    const bytes = await MeshoptDecoder.decodeGltfBufferAsync(...args);
    self.postMessage({ id, bytes }, [bytes.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
