// Manually authored questions and one explicitly located source evidence block each.
// The source validator must resolve exactly one block; no shortest-match fallback is used.
type Question = { id: string; family: string; url: string; question: string; selector: string; cue: string };
const rows: [string, string, string, string, [string, string, string?][]][] = [
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", "p", "MDN Array.filter", [
    ["What kind of copy does filter create?", "creates a shallow copy"],
    ["What does filter return when no elements pass?", "an empty array is returned"],
    ["Does filter call its callback for sparse-array empty slots?", "It is not invoked for empty slots"],
    ["What callback result keeps an element in the output?", "return a truthy value to keep the element"],
    ["What does filter require from a generic receiver?", "integer-keyed properties"],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map", "p", "MDN Array.map", [
    ["What does map create from the callback results?", "creates a new array populated"],
    ["How is each callback return value added to the result?", "added as a single element"],
    ["Does map invoke its callback for empty sparse-array slots?", "It is not invoked for empty slots"],
    ["What properties does map require from a generic receiver?", "length property and integer-keyed properties"],
    ["What should you use instead of map when you do not use its returned array?", "use forEach or for...of instead"],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/all", "p,li", "MDN Promise.all", [
    ["What does Promise.all fulfill with?", "array of the fulfillment values"],
    ["What causes Promise.all to reject?", "rejects when any of the input's promises rejects"],
    ["In what order are Promise.all values returned?", "in the order of the promises passed, regardless of completion order"],
    ["Does rejecting Promise.all cancel the remaining operations?", "does not cancel the remaining operations"],
    ["Can functions be passed directly to Promise.all instead of promises?", "Directly passing the functions to Promise.all does not work"],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map", "p", "MDN Map", [
    ["In what order does Map remember keys?", "remembers the original insertion order"],
    ["Can a Map key occur more than once?", "A key in the Map may only occur once"],
    ["What equality algorithm does Map use for values?", "SameValueZero algorithm"],
    ["How are object keys compared in a Map?", "compared by reference, not by value"],
    ["What can happen when untrusted keys are stored on a normal object?", "prototype pollution attacks"],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/slice", "p,li", "MDN String.slice", [
    ["Does string slice modify the original string?", "without modifying the original string"],
    ["Is indexEnd included in the slice?", "up to but not including indexEnd"],
    ["How is a negative indexStart interpreted?", "If indexStart < 0"],
    ["Where does slice end when indexEnd is omitted?", "slice() extracts to the end of the string"],
    ["What does slice return when normalized indexEnd is before indexStart?", "If indexEnd <= indexStart after normalizing negative values"],
  ]],

  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html", "p", "AWS Lambda timeout", [
    ["What are the default and standard maximum Lambda timeouts?", "default value for this setting is 3 seconds"],
    ["What extended timeout applies to Lambda Managed Instances and which invocation types qualify?", "asynchronous invocations and event source mapping invocations"],
    ["What should be increased before raising timeout for an SQS event source?", "increase the queue's visibility timeout"],
    ["Why can a Lambda function time out unexpectedly near its average duration?", "higher risk that the function times out unexpectedly"],
    ["What kind of test data should be used when checking Lambda timeouts?", "datasets at the upper bounds"],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html", "p", "AWS Lambda environment variables", [
    ["What information is stored in a Lambda environment variable?", "pair of strings that is stored in a function's version-specific configuration"],
    ["What does AWS recommend instead of environment variables for credentials and API keys?", "use AWS Secrets Manager instead"],
    ["Are Lambda environment variable values expanded before invocation?", "not evaluated before the function invocation"],
    ["When are published Lambda environment variables locked?", "When you publish a version"],
    ["Does update-function-configuration merge new variables with existing ones?", "entire contents of the Variables structure is replaced"],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html", "p", "AWS Lambda concurrency", [
    ["What does Lambda provision for each concurrent request?", "For each concurrent request, Lambda provisions a separate instance"],
    ["What is the default regional account concurrency limit?", "total concurrency limit of 1,000 concurrent executions"],
    ["What does one execution environment do while processing a request?", "busy and cannot process other requests"],
    ["Can the same Lambda execution environment process later requests?", "can then process additional requests"],
    ["How can Lambda concurrency be estimated in practice?", "A quick and practical way of measuring concurrency"],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html", "p", "AWS synchronous invocation", [
    ["What does Lambda do during a synchronous invocation?", "runs the function and waits for a response"],
    ["What is the request payload format?", "string that contains an event in JSON format"],
    ["What response body is returned when the function exits without error?", "response body is null"],
    ["Does Lambda wait for external extensions before sending a response?", "does not wait for external extensions"],
    ["What client read-timeout guidance applies to a long synchronous Lambda invocation?", "Set your client's read timeout higher than the function timeout"],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html", "p", "AWS Lambda memory", [
    ["How much memory can a Lambda function be configured with?", "between 128 MB and 10,240 MB"],
    ["How does Lambda allocate CPU as memory changes?", "allocates CPU power in proportion"],
    ["How much memory corresponds to one vCPU?", "At 1,769 MB"],
    ["What is the default Lambda memory setting?", "default setting, 128 MB"],
    ["How does AWS recommend finding the right Lambda memory configuration?", "monitor your functions with Amazon CloudWatch"],
  ]],

  ["react", "https://react.dev/reference/react/useState", "li", "React useState", [
    ["Where may useState be called?", "only call it at the top level"],
    ["How is a function passed as initialState treated?", "treated as an initializer function"],
    ["When does a state setter's new value become visible?", "only updates the state variable for the next render"],
    ["How does React compare a new state value with the current one?", "Object.is comparison"],
    ["When does React apply batched state updates?", "after all the event handlers have run"],
  ]],
  ["react", "https://react.dev/reference/react/useEffect", "p", "React useEffect", [
    ["When does React run an Effect cleanup before setup?", "After every commit with changed dependencies"],
    ["How does React compare Effect dependencies?", "Object.is comparison"],
    ["What does omitting the dependencies argument do?", "If you omit this argument, your Effect will re-run after every commit of the component"],
    ["What extra Effect cycle happens on the first mount in Strict Mode?", "one extra development-only setup+cleanup cycle"],
    ["When should a visual Effect use useLayoutEffect instead?", "positioning a tooltip"],
  ]],
  ["react", "https://react.dev/reference/react/useReducer", "li", "React useReducer", [
    ["What must a reducer do with state and action?", "The reducer function that specifies how the state gets updated"],
    ["How is the initial state computed when init is supplied?", "result of calling init(initialArg)"],
    ["What does dispatch receive?", "You need to pass the action as the only argument to the dispatch function", "p"],
    ["When does a dispatched state update become visible?", "only updates the state variable for the next render"],
    ["How does React compare a new reducer state to the current state?", "Object.is comparison"],
  ]],
  ["react", "https://react.dev/reference/react/useRef", "p", "React useRef", [
    ["What does useRef return?", "ref object with a single current property"],
    ["Does changing ref.current cause a component re-render?", "When you change the ref.current property, React does not re-render your component", "li"],
    ["What does React return from useRef on subsequent renders?", "On the next renders, useRef will return the same object. You can change its current property to store information and read it later"],
    ["When should ref.current not be read or written during rendering?", "Do not write or read ref.current during rendering"],
    ["Should a ref hold information that must appear on screen?", "Use state for that instead"],
  ]],
  ["react", "https://react.dev/reference/react/useContext", "p", "React useContext", [
    ["Which provider determines the value returned by useContext?", "closest SomeContext above the calling component"],
    ["What does useContext return when no provider exists above?", "defaultValue you have passed to createContext"],
    ["Do providers returned by the same component affect its useContext call?", "useContext() call in a component is not affected by providers returned from the same component", "li"],
    ["How are previous and next context values compared?", "previous and the next values are compared with the Object.is comparison", "li"],
    ["Does the default context value change when providers update?", "default value never changes"],
  ]],

  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Topics.html", "p", "ROS 2 topics", [
    ["What kind of data should ROS 2 topics carry?", "continuous data streams"],
    ["What do publishers and subscribers use to find each other?", "common name so that the entities can find each other"],
    ["How many publishers and subscribers can share a topic?", "zero or more publishers and zero or more subscribers"],
    ["What does ros2 bag record create?", "creates a new subscriber"],
    ["What units are specified for IMU angular velocity?", "radians/second"],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Parameters.html", "p", "ROS 2 parameters", [
    ["Which ROS 2 entity owns parameters?", "associated with individual nodes"],
    ["When can ROS 2 parameters configure a node?", "at startup (and during runtime)"],
    ["Which value types are supported by ROS 2 parameters?", "bool, int64, float64, string"],
    ["What does a node require by default before accepting a parameter?", "needs to declare all of the parameters"],
    ["Can a declared parameter's type normally change at runtime?", "attempts to change the type"],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Services.html", "p", "ROS 2 services", [
    ["What is a ROS 2 service?", "remote procedure call"],
    ["How long-running should ROS 2 services be?", "expected to return quickly"],
    ["What should be considered for a long-running computation that may need preemption?", "consider using an action instead"],
    ["How many service servers should use one service name?", "only ever be one service server"],
    ["Can many service clients use the same service name?", "arbitrary numbers of service clients"],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Actions.html", "p", "ROS 2 actions", [
    ["What capabilities distinguish a ROS 2 action?", "feedback and the ability to cancel or preempt the goal"],
    ["When should an action be used instead of a service?", "expected to be long running procedures"],
    ["What does an action server send while work progresses?", "sending out feedback"],
    ["How many action servers should use one action name?", "only ever be one action server"],
    ["Can many action clients use the same action name?", "arbitrary numbers of action clients"],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Nodes.html", "p", "ROS 2 nodes", [
    ["What is a ROS 2 node typically responsible for?", "each node should do one logical thing"],
    ["How can ROS 2 nodes communicate across computers?", "on a different machine"],
    ["What can a node do with a named topic?", "publish to named topics"],
    ["What can nodes create in C++ as subordinate nodes?", "create secondary instances known as subordinate nodes"],
    ["What identity do subordinate nodes share with the parent?", "ROS graph identity"],
  ]],

  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_sdg_workflows.html", "p", "Isaac Sim SDG workflows", [
    ["What does a Replicator writer do with annotator output?", "hands it to a backend"],
    ["What does each enabled annotator add?", "adds GPU and I/O cost"],
    ["What does disabling capture-on-play make the writer receive?", "only frames produced by an explicit"],
    ["What does an orchestrator step capture and process?", "captures and processes one frame"],
    ["What can increase RT subframes be useful for?", "moved a lot between two captures"],
  ]],
  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/replicator_tutorials/tutorial_replicator_getting_started.html", "p", "Isaac Sim Replicator getting started", [
    ["What does orchestrator.step trigger in Replicator?", "trigger the entire synthetic data generation"],
    ["What does rt_subframes greater than zero enable?", "reducing rendering artifacts"],
    ["What happens when wait_for_render is true?", "blocks until the renderer completes"],
    ["What can RT subframes help with under weak lighting?", "weak lighting conditions"],
    ["Which DLSS mode is recommended for synthetic-data quality?", "set the DLSS model to Quality mode"],
  ]],
  ["isaac", "https://isaac-sim.github.io/IsaacLab/main/index.html", "p", "Isaac Lab framework", [
    ["What type of framework is Isaac Lab?", "unified and modular framework for robot learning"],
    ["Which simulation platform supports Isaac Lab's photorealistic scenes?", "supports NVIDIA Isaac Sim for photo-realistic scenes"],
    ["Can Isaac Lab run without a full Isaac Sim installation?", "run standalone with the Newton physics backend"],
    ["Which physics engines are named as GPU-accelerated backends?", "PhysX and Newton"],
    ["Which learning methods are common workflows targeted by Isaac Lab?", "reinforcement learning, learning from demonstrations"],
  ]],
  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/importer_exporter/import_urdf.html", "p", "Isaac Sim URDF import", [
    ["What file format does the URDF importer convert to?", "convert it to a USD"],
    ["What must be true of the import output directory?", "write access to the output directory"],
    ["Why inspect collision meshes separately from visual meshes?", "collision meshes are often a simplified mesh"],
    ["What stiffness behavior applies to a velocity-driven joint?", "Joint stiffness are always set to zero in velocity drive mode"],
    ["What happens to stiffness and damping for torque-controlled joints?", "stiffness and damping have no effect"],
  ]],
  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/ros2_tutorials/tutorial_series/tutorial_ros2_turtlebot.html", "p", "Isaac Sim TurtleBot ROS tutorial", [
    ["What does the TurtleBot tutorial configure the robot to do?", "enable it to drive around"],
    ["What robot does the Isaac Sim TurtleBot example set up?", "In this example, you set up a Turtlebot3"],
    ["What tool preprocesses the TurtleBot URDF?", "xacro"],
    ["Which Base Type should be selected for a moveable robot base?", "Base Type as “Mobile”"],
    ["What warning applies when URDF properties are imported automatically?", "might not be accurate"],
  ]],
];

const familyPageNumbers = new Map<string, number>();
export const crossSiteQuestions: Question[] = rows.flatMap(([family, url, selector, _label, entries]) => {
  const pageNumber = (familyPageNumbers.get(family) ?? 0) + 1;
  familyPageNumbers.set(family, pageNumber);
  return entries.map(([question, cue, selectorOverride], index) => ({
    id: `${family}-${pageNumber}-${index + 1}`, family, url, question, selector: selectorOverride ?? selector, cue,
  }));
});
