/*
 * Overlay content for the printer line (shared FactoryOverlay component). KPI values are
 * mock / sample data for the demo, kept mutually consistent (412 started = 389 shipped +
 * 23 rejected, 94.4 % first-pass yield) and labelled "Sample data" in the UI. Live process
 * state comes from the line.
 */
export const PRINTER_LINE_OVERLAY = {
  title: '3D Printer Assembly Line 01',
  subtitle: 'Kitting to dispatch pallet · P1 desktop printer',
  overviewLabel: 'Line overview',
  productToggle: false,
  kpis: [
    { label: 'Printers shipped', value: '389', unit: 'units', meta: 'This week, target 400' },
    { label: 'First-pass yield', value: '94.4', unit: '%', meta: '23 rejected of 412 tested' },
    { label: 'OEE', value: '78.3', unit: '%', meta: 'Avail. 91.0  Perf. 91.2  Qual. 94.4' },
    { label: 'Takt time', value: '58', unit: 's', meta: 'Paced by electronics wiring' },
  ],
  stations: [
    {
      name: 'Component Kitting',
      summary: 'Supermarket kitting: SCARA picks 14 parts into foam cut-outs',
      liveKey: 'station1',
      kpis: [
        { label: 'Kits per hour', value: '78', unit: 'kits/h', meta: 'Capacity 82/h' },
        { label: 'Pick accuracy', value: '99.97', unit: '%', meta: '2 mispicks in 5,768 picks' },
        { label: 'Cycle time', value: '43.8', unit: 's', meta: '14 picks, pick-to-light confirmed' },
        { label: 'Supermarket stock', value: '6.5', unit: 'h', meta: 'Flow rack coverage' },
      ],
    },
    {
      name: 'Frame Assembly',
      summary: 'Real build order, every joint screwed',
      liveKey: 'station2',
      kpis: [
        { label: 'Frames per hour', value: '84', unit: 'frames/h', meta: 'Capacity 96/h' },
        { label: 'Torque in window', value: '99.9', unit: '%', meta: 'Target 2.4 Nm ± 0.2' },
        { label: 'Cycle time', value: '41.5', unit: 's', meta: '8 parts, 12 screws' },
        { label: 'Utilisation', value: '74.2', unit: '%', meta: 'Paced by kitting' },
      ],
    },
    {
      name: 'Electronics Wiring',
      summary: 'Modules fastened, 7 cables plugged and clipped',
      liveKey: 'station3',
      kpis: [
        { label: 'Harnesses per hour', value: '86', unit: 'units/h', meta: 'Capacity 104/h' },
        { label: 'Continuity first pass', value: '99.5', unit: '%', meta: '2 reworks this week' },
        { label: 'Connectors mated', value: '11', unit: 'per unit', meta: '7 circuits, latch confirmed' },
        { label: 'Cycle time', value: '58.0', unit: 's', meta: 'Line bottleneck' },
      ],
    },
    {
      name: 'Calibration & Testing',
      summary: 'Self test, belts, resonance, bed mesh, test print',
      liveKey: 'station4',
      kpis: [
        { label: 'Tests per hour', value: '80', unit: 'units/h', meta: 'Capacity 88/h' },
        { label: 'Mean bed flatness', value: '0.08', unit: 'mm', meta: 'Spec 0.12 mm or better' },
        { label: 'Heat-up time', value: '96', unit: 's', meta: 'Hotend 215 °C · bed 60 °C (real)' },
        { label: 'Cube accuracy', value: '±0.05', unit: 'mm', meta: '40 mm calibration cube' },
      ],
    },
    {
      name: 'Quality Inspection',
      summary: 'Vision QC checklist, label, reject diversion',
      liveKey: 'station5',
      kpis: [
        { label: 'First-pass yield', value: '94.4', unit: '%', meta: '23 rejects this week' },
        { label: 'Features checked', value: '46', unit: 'per unit', meta: '4 cameras + laser line' },
        { label: 'Top reject cause', value: 'Bed', unit: 'flatness', meta: '17 of 23 rejects' },
        { label: 'False rejects', value: '0.3', unit: '%', meta: 'Confirmed by rework audit' },
      ],
    },
    {
      name: 'Packaging & Dispatch',
      summary: 'Bagged, foamed, boxed, taped, labelled, palletised',
      liveKey: 'station6',
      kpis: [
        { label: 'Cartons per hour', value: '74', unit: 'cartons/h', meta: 'Good units only' },
        { label: 'Pallets shipped', value: '48', unit: 'pallets', meta: '8 printers per pallet' },
        { label: 'Label read rate', value: '100', unit: '%', meta: 'Scanned at dock door' },
        { label: 'Packaging per unit', value: '1.9', unit: 'kg', meta: '<strong>-4 %</strong> vs last month' },
      ],
    },
  ],
};
