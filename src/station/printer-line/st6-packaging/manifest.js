import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st6',
  name: 'ST6 · Packaging & Dispatch',
  type: 'Boxed, taped, labelled and palletised',
  description: 'Gantry lifts the printer by its top bar into a carton on bottom foam, the dust bag and top foam with the accessory box go in, flaps are folded, taped and labelled, then the carton is stacked 2 × 2 × 2 on the dispatch pallet.',
  tag: 'ST6',
  short: 'Packaging & Dispatch',
  order: 6,
  load: async () => (await import('./PackagingStation.js')).PackagingStation,
  fields: [
    ['Gantry', (s) => s.robot],
    ['Carton', (s) => s.carton],
    ['Pallet', (s) => `${s.pallet} / ${s.capacity}`],
    ['Dispatched', (s) => s.dispatched],
    ['Pallets Shipped', (s) => s.pallets],
  ],
});
