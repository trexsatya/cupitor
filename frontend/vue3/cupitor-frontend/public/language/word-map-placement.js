// Where new words go on a word map's canvas: the AI's position when it is
// free, otherwise the nearest free spot next to the word it connects to.
import { keepNodeOnCanvas, nodeHeight, nodeWidth } from './word-map-model.js'

const MIDDLE = { x: 1200, y: 800 }
const FIRST_RING = 180
const RING_STEP = 120
const LAST_RING = 1600
const DIRECTIONS = 12

export function boxesOverlap(a, b, gap = 20) {
  return Math.abs(a.x - b.x) < (nodeWidth(a) + nodeWidth(b)) / 2 + gap
    && Math.abs(a.y - b.y) < (nodeHeight(a) + nodeHeight(b)) / 2 + gap
}

// The anchor itself first, then rings around it, nearest first. A spot counts
// only when the whole word fits on the canvas there and touches no other word.
export function freeSpot(nodes, node, anchor) {
  const fits = spot => {
    const kept = keepNodeOnCanvas({ ...node, ...spot })
    return kept.x === spot.x && kept.y === spot.y && !nodes.some(other => boxesOverlap({ ...node, ...spot }, other))
  }
  if (fits(anchor)) return { x: anchor.x, y: anchor.y }
  for (let radius = FIRST_RING; radius <= LAST_RING; radius += RING_STEP) {
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * 2 * Math.PI
      const spot = { x: Math.round(anchor.x + radius * Math.cos(angle)), y: Math.round(anchor.y + radius * Math.sin(angle)) }
      if (fits(spot)) return spot
    }
  }
  return keepNodeOnCanvas({ ...node, ...anchor })
}

// Places the new words in order; each placed word counts for the next ones.
export function placeNewWords(placed, added, edges) {
  const all = [...placed]
  const byId = new Map(placed.map(node => [String(node.id), node]))
  const result = []
  for (const node of added) {
    const id = String(node.id)
    const otherEnd = edge => (String(edge.from) === id ? String(edge.to) : String(edge.to) === id ? String(edge.from) : null)
    const link = edges.find(edge => byId.has(otherEnd(edge)))
    const anchorNode = link && byId.get(otherEnd(link))
    const anchor = anchorNode ? { x: anchorNode.x, y: anchorNode.y } : MIDDLE
    let spot = null
    if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
      const kept = keepNodeOnCanvas(node)
      if (!all.some(other => boxesOverlap({ ...node, ...kept }, other))) spot = kept
    }
    const done = { ...node, ...(spot || freeSpot(all, node, anchor)) }
    all.push(done)
    byId.set(id, done)
    result.push(done)
  }
  return result
}
