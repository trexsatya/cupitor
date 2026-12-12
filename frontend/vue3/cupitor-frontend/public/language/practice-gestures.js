// Practice cards must behave like ordinary selectable text on desktop.
// Only real touch input may reveal a card by double-tap. (Swipe navigation
// is touch-only through GSAP Observer's 'touch' type, in language.js.)
export function isPracticeTouchDoubleTap(event, coarsePointer = false) {
  const pointerType = event?.pointerType || ''
  if (pointerType) return pointerType === 'touch'
  // Some mobile engines dispatch a MouseEvent for synthesized double taps.
  return !!coarsePointer && event?.sourceCapabilities?.firesTouchEvents !== false
}
