import { disposeTree } from './Geometry.js';

/**
 * Ports (D40): how a station takes products in and hands them on, so the same station runs alone
 * or in a line. A station's cycle keeps `ports` = { input, output } and never makes or removes a
 * product any other way:
 *
 *   input.take()        the next product, or null when none is there yet (the station waits)
 *   input.waiting       what the station shows while it waits ('Waiting for ST1')
 *   output.ready()      true when the next place can take a product (else the station holds)
 *   output.put(product) hands the product on; from then on it belongs to whoever took it
 *
 * A product is { root, serial, stage, data, dispose() }: `root` is its group (named by the
 * product id), `stage` the stage it is at, `data` what stations pass on about it (a measured
 * value, a pass/fail), `dispose()` removes it. `productHandle()` makes one.
 *
 * Alone (`standAlonePorts`) the input makes a new product each time and the output removes it:
 * the station behaves as if an endless supply came in and everything it finished was taken away.
 * In a line, the line (Line.js) replaces both ports after the station is built.
 */

/** Wraps a product's group: `dispose()` frees its geometry and the `materials` made for this unit. */
export function productHandle(root, { serial, stage, data = {}, materials = [] }) {
  return {
    root,
    serial,
    stage,
    data,
    dispose() { disposeTree(root, { materials }); },
  };
}

/**
 * Ports for a station on its own. `make(serial)` returns a new product (serials count 1, 2, 3…
 * from the last `reset()`); `put` disposes what it gets.
 */
export function standAlonePorts({ make, waiting = 'Waiting for a product' }) {
  let serial = 0;
  return {
    input: {
      waiting,
      take() {
        serial += 1;
        return make(serial);
      },
    },
    output: {
      ready: () => true,
      put: (product) => product.dispose(),
    },
    /** Serials start again at 1. The cycle calls this from its own reset(). */
    reset() { serial = 0; },
  };
}
