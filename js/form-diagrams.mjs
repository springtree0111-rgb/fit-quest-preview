const backdrop = '#edf2f8';
const frame = '#3b5069';
const support = '#8a521d';
const body = '#223a56';
const action = '#00655f';

const line = (points, color = frame, width = 5) =>
  `<polyline points="${points.map(point => point.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = ([x, y], color, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
const beam = (a, b, color = frame, width = 8) => line([a, b], color, width);
const floor = beam([30, 205], [290, 205], '#abb7c4', 2);
const seat = (x, y, lean = 0) => beam([x - 27, y], [x + 9, y], support, 9) +
  beam([x + 11, y - 5], [x + 14 + lean, y - 65], support, 11) +
  beam([x, y + 6], [x, 203], frame, 7);
const pivot = point => dot(point, '#fff', 7) + dot(point, frame, 4);
const roller = point => dot(point, support, 8);
const arrow = (a, b) => {
  const [x, y] = b;
  const angle = Math.atan2(y - a[1], x - a[0]);
  return beam(a, b, action, 4) + line([
    [x - 12 * Math.cos(angle - .55), y - 12 * Math.sin(angle - .55)], b,
    [x - 12 * Math.cos(angle + .55), y - 12 * Math.sin(angle + .55)],
  ], action, 4);
};
const side = ([head, shoulder, hips, knee, ankle, elbow, hand], foot = [ankle[0] - 15, ankle[1] + 2]) =>
  line([head, shoulder, hips, knee, ankle, foot], body, 13) + line([shoulder, elbow, hand], body, 9) +
  dot(head, body, 13) + dot(shoulder, '#d6e1ea', 3) + dot(knee, '#d6e1ea', 3);
const image = (content, viewBox = '0 0 320 220') =>
  'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">
    <rect width="100%" height="100%" fill="${backdrop}"/>${content}</svg>`);

// Side projections isolate the motion and support surfaces visible in the reference,
// leaving unconfirmed linkage, pad adjustments, and absolute joint angles out of the diagram.
const moves = {
  0: end => {
    const hand = end ? [103, 93] : [143, 93];
    return floor + seat(195, 151) + side([[185, 47],[183, 73],[187, 144],[134, 155],[130, 194],
      end ? [141, 87] : [165, 111], hand]) + beam([95, 172], hand, frame, 5) +
      pivot([95, 172]) + dot(hand, support, 5) + (end ? arrow([143, 72],[106, 72]) : '');
  },
  2: end => {
    const hand = end ? [160, 96] : [160, 37];
    return floor + beam([98, 203], [98, 23]) + beam([98, 23], [160, 23]) + pivot([160, 23]) +
      beam([160, 24], hand, frame, 3) + beam([128, hand[1]], [191, hand[1]], frame, 5) +
      beam([181, 160], [220, 160], support, 8) + beam([209, 162], [209, 203]) +
      beam([132, 143], [156, 143], support, 9) + beam([132, 143], [114, 185]) +
      side([[190, 75],[187, 97],[192, 154],[147, 153],[142, 193],
      end ? [173, 115] : [170, 66], hand]) + (end ? arrow([125, 44],[125, 91]) : '');
  },
  3: end => {
    const hand = end ? [161, 105] : [108, 102];
    return floor + beam([183, 151], [222, 151], support, 9) + beam([211, 155], [211, 202]) +
      beam([184, 111], [184, 88], support, 10) + beam([182, 107], [151, 193], frame, 6) +
      side([[195, 57],[189, 82],[205, 146],[147, 154],[135, 194], end ? [203, 109] : [149, 98], hand]) +
      beam([83, 192], hand, frame, 5) + pivot([83, 192]) + dot(hand, support, 5) +
      (end ? arrow([112, 73],[154, 73]) : '');
  },
  8: end => {
    const hand = end ? [157, 65] : [169, 41];
    return floor + beam([163, 157], [209, 157], support, 9) + beam([196, 160], [196, 202]) +
      beam([95, 186], [134, 186], support, 8) +
      side([end ? [163, 79] : [184, 59], end ? [172, 102] : [186, 83],[185, 152],[136, 155],[130, 179],
        end ? [141, 93] : [152, 71], hand], [113, 184]) +
      dot(hand, support, 5) + (end ? arrow([118, 73],[118, 109]) : '');
  },
  10: end => {
    const shift = end ? 32 : 0;
    return floor + beam([56, 196],[278, 196], frame, 7) +
      beam([70, 93],[70, 190], support, 12) + beam([61, 190],[91, 190], frame, 9) +
      beam([161 + shift, 158],[195 + shift, 158], support, 9) +
      beam([188 + shift, 151],[211 + shift, 95], support, 10) +
      beam([175 + shift, 161],[175 + shift, 190], frame, 7) +
      side([[200 + shift, 89],[188 + shift, 106],[177 + shift, 149],
        end ? [137, 143] : [116, 111],[82, 155],[166 + shift, 134],[151 + shift, 146]], [74, 139]) +
      (end ? arrow([153, 181],[216, 181]) : '');
  },
  12: end => {
    const ankle = end ? [153, 200] : [74, 168];
    return floor + seat(197, 143) + side([[192, 46],[192, 73],[185, 136],[134, 142],ankle,[168, 105],[146, 121]]) +
      beam([133, 128],[168, 128], support, 9) + pivot([133, 143]) +
      beam([133, 143], end ? [163, 194] : [84, 174], frame, 4) +
      roller(end ? [163, 194] : [84, 174]) + (end ? arrow([101, 185],[131, 196]) : '');
  },
  15: end => {
    const ankle = end ? [82, 151] : [132, 193];
    return floor + seat(198, 144, 8) + side([[196, 47],[194, 76],[185, 136],[133, 142],ankle,[170, 105],[161, 130]]) +
      beam([133, 142], end ? [92, 145] : [121, 181], frame, 4) +
      pivot([133, 142]) + roller(end ? [92, 145] : [121, 181]) +
      (end ? arrow([94, 187],[80, 160]) : '');
  },
  16: end => {
    const hand = end ? [171, 30] : [139, 64];
    return floor + seat(192, 154, -10) + side([[179, 56],[181, 80],[185, 147],[130, 157],[124, 194],
      end ? [166, 58] : [140, 100], hand]) + beam([214, 76], hand, frame, 5) +
      pivot([214, 76]) + dot(hand, support, 5) + (end ? arrow([122, 79],[122, 39]) : '');
  },
};
function hipDirection(inward, end) {
  const wide = inward ? !end : end;
  return beam([94, 81],[226, 81], frame, 15) +
    line([[124,82],[wide ? 64 : 137,155]], body, 20) +
    line([[196,82],[wide ? 256 : 183,155]], body, 20) +
    dot([124,82], '#e2eaf0', 5) + dot([196,82], '#e2eaf0', 5) +
    (end ? arrow(inward ? [75, 174] : [142, 174], inward ? [132, 174] : [69, 174]) +
      arrow(inward ? [245, 174] : [178, 174], inward ? [188, 174] : [251, 174]) : '');
}
export function formDiagram(id, end) {
  if (moves[id]) return image(moves[id](end));
  if (id === 13 || id === 17) return image(hipDirection(id === 17, end));
}

const zones = {
  chest: ['M70 50 Q85 45 98 53 L96 64 Q83 69 70 61Z M102 53 Q115 45 130 50 L130 61 Q117 69 104 64Z'],
  frontShoulder: ['M70 48 Q58 48 56 62 L64 68 72 56Z M130 48 Q142 48 144 62 L136 68 128 56Z'],
  backShoulder: ['M70 48 Q58 48 56 62 L64 68 72 56Z M130 48 Q142 48 144 62 L136 68 128 56Z', true],
  biceps: ['M58 67 L66 69 62 95 53 95Z M142 67 L134 69 138 95 147 95Z'],
  forearm: ['M52 96 L61 98 57 121 47 119Z M148 96 L139 98 143 121 153 119Z'],
  triceps: ['M58 67 L66 69 62 93 53 93Z M142 67 L134 69 138 93 147 93Z',true],
  tricepsLower: ['M52 94 L61 95 59 101 51 100Z M148 94 L139 95 141 101 149 100Z',true],
  abs: ['M91 67 H109 L108 94 100 98 92 94Z'],
  oblique: ['M75 66 L88 73 89 95 79 91Z M125 66 L112 73 111 95 121 91Z'],
  upperBack: ['M92 44 L107 44 112 54 100 61 88 54Z', true],
  midBack: ['M73 56 L89 53 100 61 110 53 127 56 115 70 100 77 85 70Z', true],
  lat: ['M71 62 L83 71 96 84 84 93 77 80Z M129 62 L117 71 104 84 116 93 123 80Z', true],
  quads: ['M74 112 Q80 104 95 111 L95 139 88 159 78 158Z M126 112 Q120 104 105 111 L105 139 112 159 122 158Z'],
  innerThigh: ['M93 112 L96 144 87 150 86 127Z M107 112 L104 144 113 150 114 127Z'],
  glutes: ['M78 103 L98 101 98 119 Q90 130 78 120Z M122 103 L102 101 102 119 Q110 130 122 120Z', true],
  sideHip: ['M74 99 L91 96 85 110 75 113Z M126 99 L109 96 115 110 125 113Z', true],
  hamstrings: ['M80 125 L95 125 94 151 87 161 79 153Z M120 125 L105 125 106 151 113 161 121 153Z', true],
  calf: ['M80 168 L93 166 91 183 84 199 79 188Z M120 168 L107 166 109 183 116 199 121 188Z', true],
};
const silhouette = `<g fill="#ccd6e2" stroke="#6c8299" stroke-width="1.75">
 <ellipse cx="100" cy="26" rx="12" ry="15"/>
 <path d="M94 40 L92 45 71 49 Q61 48 55 61 L48 91 43 121 50 128 57 125 63 100 72 76 79 91 73 110
   74 151 76 164 74 186 76 204 72 210 85 211 90 206 95 169 100 139 105 169 110 206
   115 211 128 210 124 204 126 186 124 164 126 151 127 110 121 91 128 76 137 100 143 125
   150 128 157 121 152 91 145 61 Q139 48 129 49 L108 45 106 40Z"/>
 </g>`;
export function muscleDiagram(main, helpers) {
  const layer = (names, fill, back, outline) => names.map(name => zones[name]).filter(zone => zone && Boolean(zone[1]) === back)
    .map(([path]) => `<path d="${path}" fill="${fill}" stroke="${outline}" stroke-width="1"/>`).join('');
  const figure = (back, x) => `<g transform="translate(${x} 0)">${silhouette}
    ${layer(helpers, '#e6b863', back, '#795027')}${layer(main, '#00746b', back, '#004943')}</g>`;
  return image(figure(false, -11) + figure(true, 131), '0 0 320 220');
}
