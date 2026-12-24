/** A time as the panels show it. Not `time`: a helper with the name of an element would replace the element. */
export const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour12: false })
