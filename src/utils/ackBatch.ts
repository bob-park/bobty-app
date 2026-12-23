/** Adds up drawn bytes, so not every small chunk costs a call to Rust. */
export function createAckBatcher(send: (bytes: number) => void, threshold: number = 65_536) {
  let sum = 0;

  return (bytes: number) => {
    sum += bytes;

    if (sum >= threshold) {
      send(sum);
      sum = 0;
    }
  };
}
