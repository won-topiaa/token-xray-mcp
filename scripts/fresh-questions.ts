// Questions and unique source-block cues selected from new documents before the run.
const mdn = "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/";
const memo = "https://react.dev/reference/react/useMemo";
const callback = "https://react.dev/reference/react/useCallback";
const lambda = "https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html";
export const freshQuestions = [
  [mdn + "find", "What happens when find matches no element?", "p", "If no values satisfy the testing function", [["no values satisfy", "satisfies the provided testing function"], ["undefined is returned", "undefined returned"]]],
  [mdn + "find", "How does find treat unassigned indexes in a sparse array?", "p", "not just those with assigned values", [["empty slots", "sparse arrays"], ["undefined"], ["visited", "are visited"]]],
  [mdn + "some", "What does some return when its array is empty?", "p", "for an empty array, it returns false", [["empty array"], ["returns false", "false for"]]],
  [mdn + "some", "Does some run its callback for sparse array holes?", "p", "not invoked for empty slots", [["empty slots", "sparse arrays"], ["not run", "not invoked"]]],
  [mdn + "flat", "Does flat modify its original array?", "p", "instead returns a shallow copy", [["does not alter this", "does not mutate"], ["shallow copy"]]],
  [mdn + "flat", "Which sparse-array holes does flat remove at depth one?", "p", "but empty slots in further nested arrays", [["empty slots", "sparse"], ["depth is 1", "depth of 1"], ["further nested arrays", "first level of nested arrays"]]],
  [mdn + "join", "How does join treat null and undefined values?", "p", 'instead of the string "null"', [["undefined or null", "null or undefined"], ["empty string", "empty separator"]]],
  [mdn + "join", "What does join return for an empty array?", "p", "the empty string is returned", [["array.length is 0", "empty array"], ["empty string"]]],
  [mdn + "indexOf", "Can indexOf find NaN and what comparison does it use?", "p", "NaN values are never compared as equal", [["strict equality", "=== operator"], ["NaN"], ["-1", "always returns"]]],
  [mdn + "indexOf", "Does indexOf visit empty slots in a sparse array?", "p", "skips empty slots", [["indexof"], ["skips empty slots"]]],
  [memo, "In Strict Mode how often does useMemo calculate and does this happen in production?", "li", "development-only behavior and does not affect production", [["strict mode"], ["twice"], ["development only"], ["production"]]],
  [memo, "Is useMemo a semantic guarantee when used in an effect?", "p", "not a semantic guarantee", [["performance optimization"], ["not a semantic guarantee"], ["throw away the cached value", "cached value"]]],
  [callback, "Does useCallback call the function and when does it return a new function?", "p", "React will not call your function", [["will not call your function"], ["dependencies have not changed"], ["otherwise"]]],
  [lambda, "What are the default, maximum and increment for Lambda function timeout?", "p", "default value for this setting is 3 seconds", [["default value", "default is"], ["3 seconds"], ["increments of 1 second"], ["1,800 seconds", "1800 seconds"]]],
  [lambda, "Which Lambda Managed Instances invocations allow a longer timeout and what are the exceptions?", "p", "event source mapping invocations (except Amazon MQ", [["5,400 seconds", "5400 seconds"], ["asynchronous invocations"], ["event source mapping invocations"], ["amazon mq"], ["documentdb"]]],
] as const;
