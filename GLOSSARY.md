# ayme

ayme turns the Page Object Models of an app's Playwright tests into tools that coding agents, in-browser agents and the app's own code call on the running page.

## Language

**Page Object Model (POM)**:
A class that describes a page or a meaningful part of a page through the elements and actions it provides. A class is one when it is marked as such, directly or through a class it extends; being used by a POM does not make a class one.

**Page Object**:
An instance of a Page Object Model. It represents one occurrence of the page or part of a page described by that model.

**Page Object Child**:
A part of a Page Object that its model declares, marked `@ayme.child` or `@ayme.collection`: one element, one Page Object, or a Child Collection of either. A member that is not marked is not a child, whatever it holds.

**Child Collection**:
A Page Object Child, marked `@ayme.collection`, that stands for any number of elements, or of Page Objects of one model. Each one it holds is told apart by its index, as in `rows[1]`.
_Avoid_: Page Object Collection, collection child

**Page Object Action**:
A public method of a Page Object marked `@ayme.action`.

**Page Object Tool**:
A tool generated from a Page Object Action of a class, named after the class; one per action, whatever the number of instances. A tool of a class with a Page Object Root is told which Page Object to run on by its Page Object Id; the action's own arguments sit beside it. The Goal Loop may choose it, and WebMCP publication offers it to agents.

**Agent Description**:
The text an agent reads about a tool, beside its name and input schema. A Page Object Tool's is the description its author wrote, followed by the Page Objects the page shows afterwards; any other tool's is its own description. A Page Object Tool that says nothing beyond its name and schema has none; WebMCP publication and the Goal Loop, which need one, name the action instead.
_Avoid_: computed description, composed description

**Structural Page State**:
A model-facing observation of the currently presented page structure and its Page Object Root Marks. Normally scrollable content and modal-blocked content remain represented. Known hidden or unreachable off-canvas Page Object subtrees are omitted. Structural inclusion does not imply interaction availability.

**Structural Ref**:
A capture-scoped address for a node in Structural Page State. The ref itself has no identity guarantee across captures; within a Page State Session, an earlier ref may resolve to the current incarnation of a reconciled node. Its grammar (a real `e…` ref, which Playwright may prefix with a frame as `f…e…`, a synthetic `s_…` ref, and its `ayme-ref=…` selector) is owned by core's structural observation module; nothing else restates it. A ref is acted on through ayme's own selector engine, which resolves it from the current capture, so a synthetic ref is as actionable as a real one; a synthetic ref stays with its root element across the session's captures, as Playwright keeps a real ref with its element. A ref names an element, for a Browser Tool or a Custom Tool; it does not name a Page Object, which has a Page Object Id.

**Page State Session**:
The lifetime within one browser document during which ayme maintains best-effort continuity between successive Structural Page States. It also records the document's interaction history: its Visits, the actions taken and what each caused. Each Host keeps its own over one document.

**In-page Module**:
The one per-document instance of ayme's DOM work that every Host binds to. The first Host to reach the document installs it, every later Host binds to it, and a Host of another version is refused.
_Avoid_: injected script (Playwright's own)

**Host**:
A side that drives a page through Playwright's `Page`: the page's own runtime, or a Node process such as a Session.

**Session**:
One running ayme connected to one browser, started with `ayme open` or `ayme attach`. It runs the project's Page Objects in Node, as the Host of each Tab it works on. An agent reaches it through the `ayme` commands, a developer through the Inspector. A project folder can have several, each with a name.
_Avoid_: daemon, server, background process, front. Not a Page State Session, which is what ayme remembers of one document. A page that ships ayme is not a Session.

**Tab**:
One tab of a Session's browser. It shows one page at a time and outlives it: a page load gives the Tab a new page. A Session works on the most recently active Tab unless a command names another. The Session gives each Tab an id, written `t<n>`, the first time it finds the Tab in the browser's tab list. The Tab keeps it across page loads until it closes, and no other Tab is given it. A tab that shows the Inspector window is none of the Session's Tabs and has no id.
_Avoid_: window, target

**Swap**:
Replacing a Session's Page Objects with the ones rebuilt after an edit to their source. It happens only between Runs. A build that fails causes no Swap: the Session keeps the Page Objects it has.
_Avoid_: reload, refresh, which mean a page load

**Visit**:
One stretch of a Page State Session between navigations: from document load, or from a same-document navigation, to the next. Interaction history is scoped by Visits.

**Page Object Root**:
The element the model's `root` names: the one that anchors a Page Object instance in the observed structure.

**Page Object Root Mark**:
The class name a Structural Page State shows on a node that is the Page Object Root of a present Page Object. A node that is the root of several Page Objects carries one mark per class. Only roots are marked; the nodes nested under a root belong to its Page Object.
_Avoid_: label, POM label, Page Object label

**Page Object Id**:
The name a caller gives a Page Object of a class with a Page Object Root when it calls one of its Page Object Tools, written `po<n>`. It is unique within the Host that gave it: within one page for a page's own runtime, across all its Tabs for a Session. It is good only with that Host. The id belongs to the Page Object, its class and the element of its Page Object Root: two classes rooted at one element are two Page Objects with two ids. It is kept while that element stays on the page and is never given to another Page Object. A Swap keeps it when the class name and the element are unchanged. It is not a Structural Ref and neither can stand in for the other. A Structural Page State an agent reads shows it on the Page Object Root beside the Page Object Root Mark.
_Avoid_: Instance Ref, instance id, Page Object ref

**Page Object Tree**:
The Page Objects on a page, as an agent reads them through `page_objects` in WebMCP publication or through `ayme page-objects`: each present Page Object under its class name, nested as its model nests its Page Object Children, each declared child shown with its value, and each Page Object of a class with a Page Object Root with its Page Object Id. It names no tool, carries no schema or Page Object definition, and shows no Structural Ref. A Page Object Tool's answer to an agent reports how it changed: the Page Objects that appeared, in full, those that went away, and the values that changed.
_Avoid_: Page Object Screen, POM screen, instance tree, Page Object snapshot

**Page Object Presence**:
Whether a Page Object can be associated with rendered UI in the current layout's normally scroll-reachable area, independently of modal blocking or obstruction. A Page Object Model may declare its own presence predicate, which narrows the default.

**Page Object Availability**:
Whether a live Page Object is currently available for interaction through its root in the user-facing page. Rooted Page Objects must be present to be available. A root-less Page Object without a presence predicate is present while registered, and available while present. DOM presence alone does not imply either structural presence or availability.

**Action Availability**:
Whether a Page Object Action can run right now. An action is available when its Page Object is available and its availability predicate, if it declares one, holds. Actions without a predicate share their Page Object's availability. Availability never adds or removes a Page Object Tool; it says whether a listed tool would run. On a collection action, availability is judged once per present instance: the tool is available while any instance passes, and otherwise carries the first failing instance's Availability Reason.

**Availability Reason**:
The one fact that makes a Page Object Action, or a Browser Tool call on a single element, unavailable, as a string. The runtime writes it when a click would not reach the root or the element, or when an element a tool types into cannot take focus, naming the element in the way by its role and accessible name when it has a role to name it by; the author's predicate writes it otherwise. The runtime never infers more than it measured.

**Browser Tool**:
A built-in operation on the page itself, as opposed to one a Page Object provides. It addresses its target by Structural Ref or by selector. One that acts on a single element is also an operation the Goal Loop may choose, and offers and accepts only elements its input would reach: a click for one that clicks or hovers, focus for one that types or selects. It reaches an agent in the page through WebMCP publication, and a Session does not offer it.

**Locator Recommendation**:
A Playwright locator string derived for one element, optionally relative to a container element. It matches exactly that element and never contains a Structural Ref. It is code for a Page Object Model, not an address for a later tool call.
_Avoid_: selector suggestion

**Custom Tool**:
An operation an app registers that applies to one element. One registration makes it a published tool and an operation the Goal Loop may choose. It reaches an agent in the page through WebMCP publication, and a Session does not offer it.

**Settled Page**:
A page that has shown no activity for a quiet window after an action. A wait for it is bounded by a deadline and reports whether the page became stable.

**Change Record**:
What changed around an action: the difference between the Structural Page State the caller last received and the Settled Page after the action. It is read in two parts: what changed before the action, and what the action changed. An agent's answer from a Page Object Tool carries none; it reports how the Page Object Tree changed instead.

**Run**:
One execution of a tool, from its start to its outcome. It is started by a Caller, or inside another Run, which is then its parent. A goal Run's children are the Runs its Goal Loop's steps executed; a Custom Tool's children are the Runs it starts.
_Avoid_: tool call, invocation

**Caller**:
Whoever starts a top-level Run from outside: an agent through WebMCP or the `ayme` commands, a developer through the Inspector, or the app's own code. A Caller names itself. A Run started inside another Run has a parent instead.

**Interaction**:
One input given to the page, such as a click, fill, key press, hover, selection or drag on an element, or a keyboard or mouse input that names no element. A Run gives it, or a person does while being recorded. A Run's Interactions are the ones it performed itself; its child Runs have their own.
_Avoid_: step, page operation, action (on its own)

**ayme inspect**:
The product a developer and their agent use to work with an app's Page Objects during development: the `ayme` commands, which an agent runs beside its browser automation, and the Inspector.

**ayme capture**:
The product that records a person driving a page: the `ayme capture` command, the Recorder, and the Recording Packages it writes.

**Recorder**:
The tool that listens while a person drives a page in a browser, and writes what it saw to a Recording Package.

**Recording Package**:
What the Recorder writes for one recording: the page structure at the start of each Visit, the Interactions in order with a Change Tree for what each one changed, the Recorded Assertions, and the Playwright trace of the whole session.

**Recorded Assertion**:
A mark a person makes while being recorded: that an element they pick must be visible at that point. It gives the page no input, so it is not an Interaction. A Recording Package writes it in the list of Interactions, with no Change Tree.
_Avoid_: assertion interaction

**Change Tree**:
The page structure after a change, with every node that was added, removed or changed marked. The Recorder writes one for what an Interaction changed, and one for a change it could not tie to an Interaction.

**Goal Loop**:
Drives the page toward a natural-language goal in steps. In each step a System One model (a fast model that picks among given options, currently Jev), not the calling agent's LLM, chooses at most one operation to run. The calling agent starts it and receives a Handover.

**Goal Values**:
Labelled strings or numbers the calling agent passes with a goal. At any step the Goal Loop may pick one for a parameter it cannot fill from the page; it never writes a value itself.

**Handover**:
The Goal Loop returning control to the calling agent, with the reason it stopped, what it did, and what to do next.

**Step Decision**:
What one step of the Goal Loop does, decided from the page the loop received, the goal, the Goal Values and the steps so far: an operation with its arguments, or the reason the loop stops. The Goal Loop runs the operation and records the step; it does not decide.

**Decision Endpoint**:
The route in an app's own backend that adds the provider's key and Jev model to a decision request and forwards it to that provider. ayme provides its definition; the app deploys and gates it.
_Avoid_: relay (means the WebMCP local relay), proxy.

**Inspector**:
The panel that shows a page's Page Objects, its Structural Page State and its tools, and lets a developer run those tools by hand. It runs inline in a page that ships ayme, and for a Session in a window of its own or in an Agent App's chat.
_Avoid_: debug panel, debugger, POM inspector

**Build without ayme**:
A browser build that contains no ayme runtime and no Page Object Model implementation. Application code that imports ayme still loads; what it would call is not there.
_Avoid_: stripped build, removed build, production build (a production build may include ayme)

**Demo Mode**:
The Inspector's setting for showing people what an agent does: it pauses briefly before each action and shows a cue where each click lands, whoever makes the call (the panel, an agent or WebMCP). Off by default, so calls run at full speed.
_Avoid_: slow mode, demo trace

**Agent App**:
The program a developer runs an agent in: Cursor, Claude Desktop, T3 Code, Claude Code. It can start `ayme mcp` and connect to it over MCP, and some then show an MCP App, a page the server gives them, inside the chat.
_Avoid_: host, MCP host (the MCP standard's words for it; Host means something else here), MCP client

**Peek**:
A named view of application state that the page does not show, declared by the app. A developer reads it on demand in the Inspector while the app runs. Reading it changes nothing.

**Peek Tool**:
The tool through which one Peek is read, from every live instance of it. It shows in the Inspector and reaches no agent.
