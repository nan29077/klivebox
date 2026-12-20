import { Deflate, Inflate } from "fflate/browser";

function rawDeflateTransformer(format: string, Processor: typeof Deflate | typeof Inflate): Transformer<Uint8Array, Uint8Array> {
  if (format !== "deflate-raw") {
    throw new TypeError(`Edge에서 지원하지 않는 압축 형식입니다. (${format})`);
  }

  let processor: Deflate | Inflate;
  return {
    start(controller) {
      processor = new Processor((output) => {
        if (output.length > 0) controller.enqueue(output);
      });
    },
    transform(chunk) {
      processor.push(chunk);
    },
    flush() {
      processor.push(new Uint8Array(0), true);
    },
  };
}

// Next.js 14 Edge에서 JOSE가 사용하는 raw DEFLATE 형식을 Web Streams로 제공한다.
export class EdgeCompressionStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(format: string) {
    super(rawDeflateTransformer(format, Deflate));
  }
}

export class EdgeDecompressionStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(format: string) {
    super(rawDeflateTransformer(format, Inflate));
  }
}
