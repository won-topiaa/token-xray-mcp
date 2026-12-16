// Draft labels only. This set is neither frozen nor a held-out evaluation.
// Each cue locates a candidate source block, not a verified complete answer.
export const crossSiteDraft = [
  ["https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "What kind of copy does filter create?", "p", "creates a shallow copy"],
  ["https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "What does filter return when no array elements pass?", "p", "an empty array is returned"],
  ["https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "Does filter call its callback for empty slots?", "p", "It is not invoked for empty slots"],
  ["https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "What callback result keeps an element in the output?", "p", "return a truthy value to keep the element"],
  ["https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "What does filter require from a generic receiver?", "p", "integer-keyed properties"],

  ["https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", "What is the standard Lambda function timeout and what exceptions apply?", "tr", "Function timeout"],
  ["https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", "What is the Lambda function memory allocation range?", "tr", "Function memory allocation"],
  ["https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", "What is the aggregate limit for Lambda environment variables?", "tr", "Function environment variables"],
  ["https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", "How many Lambda layers can a function have?", "tr", "Function layers"],
  ["https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", "What is the Lambda per-function concurrency scaling limit?", "tr", "Function concurrency scaling limit"],

  ["https://react.dev/reference/react/useState", "Where may a component call useState?", "li", "You can’t call it inside loops or conditions"],
  ["https://react.dev/reference/react/useState", "What does passing a function as initialState do?", "li li", "treated as an initializer function"],
  ["https://react.dev/reference/react/useState", "When does the state update become visible after calling a setter?", "li", "only updates the state variable for the next render"],
  ["https://react.dev/reference/react/useState", "How does React compare a new state value with the current state?", "li", "Object.is"],
  ["https://react.dev/reference/react/useState", "When does React apply batched state updates?", "li", "after all the event handlers have run"],

  ["https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "What kind of data should ROS 2 topics carry?", "p", "continuous data streams"],
  ["https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "What does anonymous mean for a ROS 2 subscriber?", "p", "doesn’t generally know or care"],
  ["https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "How many publishers and subscribers can share a topic?", "p", "zero or more publishers and zero or more subscribers"],
  ["https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "What does the ROS 2 recording command create?", "p", "creates a new subscriber"],
  ["https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "What units are specified for IMU angular velocity?", "li", "radians/second"],

  ["https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "What do a writer and a backend each do in Replicator?", "p", "hands it to a backend"],
  ["https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "What happens by default when the Replicator timeline ticks?", "p", "captures a frame every time the timeline ticks"],
  ["https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "What frames reach the writer after capture-on-play is disabled?", "p", "only frames produced by an explicit"],
  ["https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "What does an orchestrator step do?", "p", "captures and processes one frame"],
  ["https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "What does rt_subframes control during capture?", "p", "number of times the renderer produces the same logical frame"],
] as const;
