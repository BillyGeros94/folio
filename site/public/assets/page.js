// The How page and Not found: the shared shell, the lanes on Not found, and the current coverage figures.
import { lanesHtml } from "./parts.js";
import { $, fresh, freshCounts, reveal } from "./shell.js";

reveal();
const hall = $("#hall");
if (hall) hall.innerHTML = lanesHtml();
if ($("[data-reg]")) freshCounts();
if ($("[data-cov]")) fetch("/api/status").then((r) => r.json()).then(fresh).catch(() => { /* the page keeps its own figures */ });
