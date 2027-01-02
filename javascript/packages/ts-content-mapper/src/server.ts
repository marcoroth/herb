import { parseArgs } from "node:util"

import { Herb } from "@herb-tools/node-wasm"
import { ErrorCodes, ResponseError, StreamMessageReader, StreamMessageWriter, createMessageConnection } from "vscode-jsonrpc/node"

import { transform } from "./transform.js"

import type { InitializeParams, InitializeResult, TransformParams, TransformResult } from "./protocol.js"

const { values } = parseArgs({
  options: {
    "elements-module": { type: "string" },
  },
})

const options = { elementsModule: values["elements-module"] }

const connection = createMessageConnection(
  new StreamMessageReader(process.stdin),
  new StreamMessageWriter(process.stdout),
)

connection.onRequest("initialize", async (params: InitializeParams): Promise<InitializeResult> => {
  if (!params.positionEncodings.includes("utf-16")) {
    throw new ResponseError(ErrorCodes.InvalidParams, "The Herb content mapper requires the utf-16 position encoding.")
  }

  await Herb.load()

  return { positionEncoding: "utf-16", diagnosticSource: "herb" }
})

connection.onRequest("openProject", () => ({}))
connection.onRequest("closeProject", () => null)
connection.onRequest("transform", (params: TransformParams): TransformResult => transform(Herb, params.content, options))

connection.listen()
