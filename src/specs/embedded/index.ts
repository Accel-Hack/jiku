import * as v from "valibot";
import { timing } from "./timing";

import { bitLayout } from "./bits";

export const embeddedDiagram = v.variant("mode", [timing, bitLayout]);
