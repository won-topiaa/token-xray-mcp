import { writeFile } from "node:fs/promises";
import { fetchHtml } from "../src/core/analyzer.js";
import { containsQuote, mapConcurrent, sourceText } from "./answer-model.js";
import { sha256 } from "./evidence-block.js";

type Probe = [question: string, ...quotes: string[]];
const pages: [family: string, url: string, probes: Probe[]][] = [
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/picture", [
    ["What fields does a browser evaluate to choose a suitable source?", "srcset, media, and type attributes"],
    ["Why does the picture element still need an img element?", "a fallback in case none of the offered"],
    ["What does a browser do when it cannot decode a MIME type listed on a source?", "does not support the given type", "the <source> element is skipped"],
    ["What is the use for cropping differently on a small display?", "Cropping or modifying images for different media conditions"],
    ["What does the browser use without sizes?", "the default size of the image as specified by its dimensions in pixels"],
  ]],
  ["mdn", "https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images", [
    ["How does the browser handle multiple matching conditions? Can the slot width be a percentage?", "ignores everything after the first matching condition", "cannot use a percentage as the slot width"],
    ["What happens when the source list has no candidate of the exact slot size?", "choose the first image that is bigger than the chosen slot size and scale it down to fit"],
    ["How does choosing a different crop contrast with choosing a different number of pixels?", "different numbers of pixels (resolution switching)", "different images suitable for different space allocations (art direction)"],
    ["What attributes must the fallback img have? What happens when no media condition matches?", "provide an <img> element, with src and alt", "default case that will apply when none of the media conditions return true"],
    ["When should media be used? Can it be combined with media conditions in sizes?", "use the media attribute only in art direction scenarios", "don't also offer media conditions within the sizes attribute"],
  ]],
  ["react", "https://react.dev/learn/preserving-and-resetting-state", [
    ["Does toggling a different JavaScript branch reset a counter if its rendered position and component type stay the same?", "same component at the same position"],
    ["What happens to descendant state if a component at the same position changes to a different type?", "resets the state of its entire subtree"],
    ["How can a developer distinguish two counters at the same position? What identity does React otherwise use?", "keys let you tell React", "React uses order within the parent"],
    ["Why can defining a component inside another component reset an input?", "a different MyTextField function is created for every render", "always declare component functions at the top level"],
    ["What happens to the state of the second counter when it is removed?", "If it gets removed, or a different component gets rendered at the same position, React discards its state"],
  ]],
  ["aws", "https://docs.aws.amazon.com/lambda/latest/dg/with-s3-example.html", [
    ["Do the S3 bucket and Lambda function need to be in the same AWS Region?", "in the same Region"],
    ["What inputs does the function retrieve from the event payload?", "the key name of the uploaded object and the name of the bucket"],
    ["What else should you use to test it after a dummy event?", "first with a dummy event, and then using the trigger"],
    ["What is the execution role for in the tutorial?", "grants a Lambda Event Function permission to access AWS services and resources"],
    ["What is the tutorial's function supposed to return? Do only additions invoke it in the tutorial description?", "returns the object type of objects", "objects are added to or deleted from"],
  ]],
  ["ros", "https://docs.ros.org/en/jazzy/Concepts/Intermediate/About-Tf2.html", [
    ["What data structure stores frame relationships over time?", "tree structure buffered in time"],
    ["Can a consumer use a central transform store instead of building one on every node?", "build its own transform information database or have a central node"],
    ["How are unchanging transforms treated? Does the library store a history for them?", "static transforms are published once", "no history is stored"],
    ["What should you do before comparing two velocities measured in different frames?", "first transform them into the same observational frame"],
    ["Why prefer the typed transform method where possible?", "read the source frame_id from the datatype", "write out the target frame_id in the resulting datatype"],
  ]],
  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/sensors/isaacsim_sensors_rtx_lidar.html", [
    ["When and on what type of hardware is the RTX Lidar simulated?", "simulated at render time on the GPU with RTX hardware"],
    ["What schema configures the OmniLidar prim?", "OmniSensorGenericLidarCoreAPI schema applied"],
    ["How do you wrap a sensor already on the stage instead of creating one?", "to wrap an existing OmniLidar prim on the stage"],
    ["Does the Lidar constructor accept both a registered config name and a direct USD path?", "the two are mutually exclusive"],
    ["What is the named render output used to obtain the sensor's results?", "GenericModelOutput AOV on the render product", "the RTXSensor renderer will write Lidar render results to the AOV"],
  ]],
  ["isaac", "https://docs.isaacsim.omniverse.nvidia.com/latest/sensors/isaacsim_sensors_physics_imu.html", [
    ["In which frame and units are acceleration and angular velocity reported?", "local x, y, z axes with stage units"],
    ["How does changing the angular velocity filter width affect the readings?", "Increasing this parameter smooths angular velocity output."],
    ["What is the minimum buffer size implied by the interpolation rule?", "two times the max of the filter width or 20, whichever is greater"],
    ["Do runtime filters pick up USD changes immediately? At what cadence does the experimental sensor read?", "stop and restart the simulation to pick up changes", "reads every physics step"],
    ["When a simulated accelerometer reports specific force, what are the values at rest and in free fall?", "+g at rest and 0 in free fall"],
  ]],
];

async function freeze(output: string) {
  const snapshots = await mapConcurrent(pages, 3, async ([family, url, probes], index) => {
    const fetched = await fetchHtml(url, 45_000);
    if (fetched.partial || fetched.url !== url) throw new Error(`Not an unchanged complete source: ${url}`);
    const source = sourceText(fetched.html);
    const questions = probes.map(([question, ...quotes], i) => {
      const missing = quotes.filter(quote => !containsQuote(source, quote));
      if (missing.length) throw new Error(`${url}: missing evidence for ${question}: ${missing.join("; ")}`);
      return { id: `${family}-${index + 1}-${i + 1}`, question, quotes };
    });
    return { url, family, fetched, hash: sha256(fetched.html), questions };
  });
  await writeFile(output, JSON.stringify({ frozenAt: new Date().toISOString(), pages: snapshots }, null, 2) + "\n", { flag: "wx" });
  console.log(`Frozen ${snapshots.reduce((n, page) => n + page.questions.length, 0)} source-checked items across ${snapshots.length} pages.`);
}

const output = process.argv[2];
if (!output) {
  console.error("Usage: benchmark:text-only:freeze -- <output.json>");
  process.exitCode = 1;
} else {
  freeze(output).catch(error => { console.error(error); process.exitCode = 1; });
}
