import { defineStation, words } from '../kit/StationManifest.js';

export default defineStation({
  id: 'factory',
  name: 'Lubricant Line · Full line',
  type: 'Station 1 → 2 → 3 as one continuous production line',
  description: 'Raw materials → filling → capping → case packing → palletizing → wrapping → finished pallet. Click a station to inspect it.',
  line: { id: 'lubricant', name: 'Lubricant Line', order: 1, full: true },
  robot: true,
  async create(context) {
    const [{ LubricantFactory }, { lineScene }] = await Promise.all([import('./LubricantFactory.js'), import('./LineScene.js')]);
    const { scene, renderer } = context;
    return lineScene(new LubricantFactory({ scene, renderer }), context);
  },
  fields: [
    ['Line State', (s) => words(s.state)],
    ['Jerry Can Supply', (s) => `${s.canStock} cans`],
    ['Carton Supply', (s) => `${s.caseStock} cartons`],
    ['Station 1', (s) => s.station1],
    ['Transfer 1 → 2', (s) => s.canTransfer],
    ['Station 2', (s) => s.station2],
    ['Transfer 2 → 3', (s) => s.caseTransfer],
    ['Station 3', (s) => s.station3],
    ['Cans Filled / Capped', (s) => `${s.cansFilled} / ${s.cansCapped}`],
    ['Cases Packed', (s) => s.casesPacked],
    ['Cases on Pallet', (s) => `${s.palletBoxes} / ${s.palletTotal}`],
  ],
});
