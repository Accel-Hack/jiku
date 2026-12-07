import * as v from "valibot";
import { timing } from "./timing";

import { bitLayout } from "./bits";

import { execution } from "./execution";

import { memoryMap } from "./memory";

export const embeddedDiagram = v.variant("mode", [timing, bitLayout, execution, memoryMap]);
