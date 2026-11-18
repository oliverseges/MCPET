import { z } from 'zod';

const coordinate = z.number().finite().min(0).max(320);
const size = z.number().finite().positive().max(320);
const paint = z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color.'), z.literal('none')]);
const style = {
  fill: paint.default('#a9cfb8'),
  stroke: paint.default('none'),
  strokeWidth: z.number().finite().min(0).max(8).default(0),
};
const shapeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ellipse'),
    cx: coordinate, cy: coordinate,
    rx: size, ry: size,
    ...style,
  }).strict(),
  z.object({
    type: z.literal('rect'),
    x: coordinate, y: coordinate,
    width: size, height: size,
    cornerRadius: z.number().finite().min(0).max(160).default(0),
    ...style,
  }).strict(),
  z.object({
    type: z.literal('polygon'),
    points: z.array(z.object({ x: coordinate, y: coordinate }).strict()).min(3).max(32),
    ...style,
  }).strict(),
  z.object({
    type: z.literal('line'),
    x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate,
    stroke: paint.default('#715344'),
    strokeWidth: z.number().finite().min(1).max(8).default(3),
  }).strict(),
]);

export const appearanceSchema = z.object({
  shapes: z.array(shapeSchema).min(1).max(64).describe(
    'Draw the creature back-to-front on a 320x320 canvas: ellipses, rectangles, polygons, and lines. Coordinates 0-320; six-digit hex colors or none. Include body, head, and features such as wings, gills, tentacles, horns, or tails. No raw SVG, files, URLs, or external images.',
  ),
  face: z.object({
    x: z.number().finite().min(60).max(260).default(160),
    y: z.number().finite().min(60).max(250).default(139),
    scale: z.number().finite().min(0.4).max(1.3).default(1),
    visible: z.boolean().default(true),
  }).strict().default({ x: 160, y: 139, scale: 1, visible: true }).describe(
    'Place the automatically animated eyes, cheeks, nose, and mouth at this center. Leave room in the head for the face. Set visible=false for an eyeless creature or to draw a custom face in shapes.',
  ),
}).strict().describe(
  'Optional agent-authored vector portrait template. The calling agent can design it directly using these shapes; no image-generation tool is required. Shapes replace the default body; status card and mood effects are added by MCPET.',
);

export type Appearance = z.infer<typeof appearanceSchema>;

export function drawAppearance(appearance: Appearance): string {
  return appearance.shapes.map(shape => {
    if (shape.type === 'line') {
      return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}" stroke-linecap="round"/>`;
    }
    const attributes = `fill="${shape.fill}" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}" stroke-linejoin="round"`;
    switch (shape.type) {
      case 'ellipse':
        return `<ellipse cx="${shape.cx}" cy="${shape.cy}" rx="${shape.rx}" ry="${shape.ry}" ${attributes}/>`;
      case 'rect':
        return `<rect x="${shape.x}" y="${shape.y}" width="${shape.width}" height="${shape.height}" rx="${shape.cornerRadius}" ${attributes}/>`;
      case 'polygon':
        return `<polygon points="${shape.points.map(point => `${point.x},${point.y}`).join(' ')}" ${attributes}/>`;
    }
  }).join('');
}
