export const holdoutPages = {
  mdn: [
    "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag",
    "https://developer.mozilla.org/en-US/docs/Web/API/AbortController",
    "https://developer.mozilla.org/en-US/docs/Web/API/Response",
    "https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/contain",
    "https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver",
  ],
  aws: [
    "https://docs.aws.amazon.com/lambda/latest/dg/python-handler.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/chapter-layers.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html",
  ],
  react: [
    "https://react.dev/reference/react/useDebugValue",
    "https://react.dev/reference/react/useLayoutEffect",
    "https://react.dev/reference/react/Suspense",
    "https://react.dev/reference/react-dom/components/common",
    "https://react.dev/learn/you-might-not-need-an-effect",
  ],
  ros: [
    "https://docs.ros.org/en/jazzy/Concepts/Basic/About-Interfaces.html",
    "https://docs.ros.org/en/jazzy/How-To-Guides/Launching-composable-nodes.html",
    "https://docs.ros.org/en/jazzy/Tutorials/Intermediate/Launch/Creating-Launch-Files.html",
    "https://docs.ros.org/en/jazzy/Tutorials/Beginner-CLI-Tools/Understanding-ROS2-Actions/Understanding-ROS2-Actions.html",
    "https://docs.ros.org/en/jazzy/Tutorials/Beginner-CLI-Tools/Understanding-ROS2-Topics/Understanding-ROS2-Topics.html",
  ],
  isaac: [
    "https://docs.isaacsim.omniverse.nvidia.com/latest/sensors/isaacsim_sensors_physics_contact.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/physics/new_physics_engine.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/robot_setup_tutorials/tutorial_pickplace_example.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/robot_simulation/articulation_controller.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/assets/usd_assets_camera_depth_sensors.html",
  ],
} as const;

export const consumedHoldoutPages = {
  mdn: [
    "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control",
    "https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal",
    "https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams",
    "https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overscroll-behavior",
    "https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API",
  ],
  aws: [
    "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/lambda-managed-instances.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-errorhandling.html",
    "https://docs.aws.amazon.com/lambda/latest/dg/snapstart.html",
  ],
  react: [
    "https://react.dev/reference/react/useOptimistic",
    "https://react.dev/reference/react/useDeferredValue",
    "https://react.dev/reference/react/useImperativeHandle",
    "https://react.dev/reference/react-dom/createPortal",
    "https://react.dev/reference/react-dom/client/hydrateRoot",
  ],
  ros: [
    "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Domain-ID.html",
    "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Composition.html",
    "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Security.html",
    "https://docs.ros.org/en/jazzy/How-To-Guides/Overriding-QoS-Policies-For-Recording-And-Playback.html",
    "https://docs.ros.org/en/jazzy/Tutorials/Advanced/Simulators/Simulation-Main.html",
  ],
  isaac: [
    "https://docs.isaacsim.omniverse.nvidia.com/latest/installation/install_container.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/installation/install_python.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/sensors/isaacsim_sensors_camera.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/physics/simulation_fundamentals.html",
    "https://docs.isaacsim.omniverse.nvidia.com/latest/reference_material/sim_performance_optimization_handbook.html",
  ],
} as const;
