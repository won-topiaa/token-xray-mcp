export type AnswerQuestion = {
  id: string;
  family: string;
  url: string;
  question: string;
  required: readonly string[];
  anchors: readonly string[];
};

type Item = [question: string, required: string[], anchors: string[]];
const pages: [family: string, url: string, items: Item[]][] = [
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/allSettled", [
    ["How can a caller distinguish the outcome of each input without catching each rejection separately?", ["Each result has a status of fulfilled or rejected.", "Fulfillment supplies value; rejection supplies reason."], ["fulfilled", "rejected", "value", "reason"]],
    ["Does the result array follow completion order or input order?", ["It follows the order of the inputs regardless of completion order."], ["in the order of the promises passed"]],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/hasOwn", [
    ["Does an own property explicitly set to undefined pass the test? What about an inherited property?", ["An existing own property passes even if its value is undefined.", "An inherited property does not pass."], ["null or undefined", "inherited"]],
    ["Why use this static method on an object made with Object.create(null)?", ["A null-prototype object does not inherit hasOwnProperty.", "Object.hasOwn can check its own properties directly."], ["null-prototype", "hasownproperty"]],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set", [
    ["Can a Set distinguish +0 from -0 or store NaN twice as distinct values?", ["It cannot distinguish +0 and -0.", "NaN compares equal to NaN for Set membership."], ["samevaluezero", "nan"]],
    ["If I insert b before a, then add b again, in which order do those values iterate?", ["b then a.", "Adding an already present value does not change order."], ["insertion order", "an identical element already in the set"]],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-ephemeral-storage.html", [
    ["What is the allowed range and increment for configuring temporary disk space?", ["512 MB through 10,240 MB inclusive.", "1 MB increments."], ["512 mb", "10,240 mb", "increments"]],
    ["Do separate execution environments share this temporary storage, and is it encrypted at rest?", ["Storage is unique to each execution environment.", "Data is encrypted at rest with an AWS-managed key."], ["unique to each execution environment", "encrypted at rest"]],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-versions.html", [
    ["Can I edit the code of an already published version, and which version represents the mutable code?", ["Published version code is immutable.", "$LATEST represents the mutable/unpublished version."], ["immutable", "$latest"]],
    ["How does a caller identify a specific numbered function version by ARN?", ["Use a qualified ARN by appending a colon and the version number."], ["qualified arn", "version number"]],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/configuration-aliases.html", [
    ["Does an alias itself contain code, or what does it point to?", ["An alias is a pointer to a function version.", "It can be updated to point to a different version."], ["pointer to a function version", "update"]],
    ["Can an alias send traffic to two versions without requiring callers to change their alias ARN?", ["Yes, an alias can split traffic between two versions using weighted routing."], ["two", "weighted"]],
  ]],
  ["react", "https://react.dev/reference/react/useId", [
    ["Can I call this Hook to create React list keys? Where should those keys come from?", ["Do not use useId for list keys.", "Keys should come from the data."], ["keys should be generated from your data"]],
    ["What must match on the client and server for generated IDs to agree during hydration?", ["The component trees must be identical on the server and client."], ["identical component tree"]],
  ]],
  ["react", "https://react.dev/reference/react/useSyncExternalStore", [
    ["What must repeated getSnapshot calls return while the store has not changed?", ["They must return the same value.", "React uses Object.is when deciding if it changed."], ["repeated calls", "object.is"]],
    ["What happens on server rendering if getServerSnapshot is omitted?", ["Server rendering the component throws an error."], ["getserversnapshot", "throw an error"]],
  ]],
  ["react", "https://react.dev/reference/react/useTransition", [
    ["Why can't a Transition update be used to control a text input?", ["Transition updates cannot control text inputs; input state must be updated synchronously."], ["control text inputs", "synchronously"]],
    ["Do state updates after an awaited call automatically become Transition updates?", ["No.", "Currently those updates must be wrapped in another startTransition."], ["after any async requests", "another starttransition"]],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Quality-of-Service-Settings.html", [
    ["Will a best-effort publisher and a reliable subscription connect?", ["No; the offered best-effort reliability does not meet the subscription's reliable request."], ["best effort", "reliable"]],
    ["Which durability must both endpoints use for a late subscriber to receive old samples?", ["Both publisher and subscription must use transient local durability."], ["transient local", "late"]],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Executors.html", [
    ["Does the default spin in the C++ client library use one thread or a thread pool?", ["rclcpp::spin uses a SingleThreadedExecutor; it runs on one thread."], ["singlethreadedexecutor", "rclcpp::spin"]],
    ["Under callback backlog, is the executor's selection FIFO across all queues?", ["No; under overload it processes handles in round-robin fashion, not FIFO."], ["round-robin", "not in fifo order"]],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/How-To-Guides/Using-callback-groups.html", [
    ["Which callback group type allows overlapping executions of the same callback?", ["Reentrant permits concurrent instances of the same callback.", "Mutually Exclusive does not."], ["reentrant", "same callback", "mutually exclusive"]],
    ["What is the node's default group type if I leave it unspecified?", ["The default is a Mutually Exclusive Callback Group."], ["default callback group", "mutually exclusive"]],
  ]],
  ["isaac", "https://isaac-sim.github.io/IsaacLab/main/source/isaaclab/installation.html", [
    ["What backend is installed by default, and does that installation require Isaac Sim?", ["Newton is installed by default.", "The standard installation works without Isaac Sim."], ["installs newton by default", "runs without isaac sim"]],
    ["For GPU training, what GPU capability and software compatibility does the requirement list?", ["A CUDA-capable NVIDIA GPU supported by both the selected Newton solver and PyTorch."], ["cuda-capable nvidia gpu", "selected newton solver and pytorch"]],
  ]],
  ["isaac", "https://isaac-sim.github.io/IsaacLab/main/source/isaaclab/environments.html", [
    ["Do the browser demos use the same controller for UR10 reach and cube stacking?", ["No. UR10 reach uses a pretrained policy; cube stacking uses a scripted controller."], ["ur10 reach", "pretrained policies", "uses a scripted controller"]],
    ["Where do I select the Steel solver in the command builder, and what value should I use?", ["Use newton_steel under physics= for tasks that support it."], ["newton_steel", "physics=", "tasks that offer the steel solver"]],
  ]],
  ["isaac", "https://isaac-sim.github.io/IsaacLab/main/source/concepts/task_workflows.html", [
    ["For a new single-agent task, what approach does the guide suggest starting with, and why?", ["Start with manager-based.", "It lets you reuse existing terms and add custom ones as needed."], ["useful starting point", "reuse existing terms"]],
    ["Does choosing manager-based instead of direct also pick a physics backend?", ["No. It changes how the task code is organized, not the physics backend."], ["organize the task code", "does not select a physics backend"]],
  ]],
];

export const answerQuestions: AnswerQuestion[] = pages.flatMap(([family, url, items], page) =>
  items.map(([question, required, anchors], item) => ({
    id: `${family}-${page + 1}-${item + 1}`, family, url, question, required, anchors,
  })));
