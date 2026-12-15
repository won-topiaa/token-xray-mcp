// Prospective, source-checked labels. Cues identify one complete source paragraph or quota row;
// they are never included in the MCP query. No FAQ heading is supplied to the selector.
const mdn = "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/";
const sqs = "https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html";
const react = "https://react.dev/reference/react/useRef";
export const transferQuestions = [
  [mdn + "includes", "How does includes compare NaN and signed zero?", "p", "SameValueZero algorithm"],
  [mdn + "includes", "What value does includes see in empty sparse-array slots?", "p", "iterates empty slots"],
  [mdn + "includes", "Will includes search if fromIndex already reaches the array length?", "p", "The array will not be searched."],
  [mdn + "slice", "Is the end index included, and does slice modify its input?", "p", "original array will not be modified"],
  [mdn + "slice", "Does a sparse portion lose its empty slots when sliced?", "p", "preserves empty slots"],
  [mdn + "every", "What truth value does every return for an empty array?", "p", "vacuously true"],
  [mdn + "every", "Are callbacks invoked on missing indexes by every?", "p", "not invoked for empty slots"],
  [mdn + "at", "Does at try to access the property for an out-of-range index?", "p", "without attempting to access"],
  [mdn + "at", "What makes at generic on array-like objects?", "p", "only expects the this value"],
  [sqs, "What are the default, minimum and maximum message retention periods?", "tr", "1,209,600 seconds"],
  [sqs, "What are the default and maximum message timer delays?", "tr", "maximum is 15 minutes"],
  [sqs, "Which message size limits and client restrictions apply when using S3?", "tr", "only for synchronous clients"],
  [sqs, "What are the default and allowed range for the visibility timeout?", "tr", "maximum is 12 hours"],
  [react, "How does useRef object identity behave on the next renders?", "p", "You can change its current property to store information"],
  [react, "Should changing values displayed on screen use state or a ref, and why?", "p", "refs are not appropriate for storing information"],
] as const;
