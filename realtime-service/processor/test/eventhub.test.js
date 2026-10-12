import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBody } from "../src/eventhub.js";

test("body đã là object (SDK tự parse khi chỉ có 1 dòng JSON)", () => {
  assert.deepEqual(parseBody({ kind: "state" }), [{ kind: "state" }]);
});

test("body Buffer nhiều dòng JSON (ASA Line separated)", () => {
  const body = Buffer.from('{"kind":"state"}\r\n{"kind":"alert"}\n\n');
  assert.deepEqual(parseBody(body), [{ kind: "state" }, { kind: "alert" }]);
});

test("body dạng mảng JSON (ASA Array) và Uint8Array", () => {
  assert.deepEqual(parseBody(new TextEncoder().encode('[{"a":1},{"a":2}]')), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseBody([{ a: 1 }]), [{ a: 1 }]);
});

test("body rỗng -> không có message; JSON hỏng -> ném lỗi", () => {
  assert.deepEqual(parseBody(null), []);
  assert.deepEqual(parseBody(""), []);
  assert.throws(() => parseBody("{hong"));
});
