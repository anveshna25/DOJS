import { describe, expect, it } from "vitest";
import { evaluateDownstreamReadiness, validateDagGraph } from "./dag";

describe("DAG validation and readiness", () => {
  it("validates Monthly Report diamond DAG with parallel middle stage", () => {
    const res = validateDagGraph(
      [
        { nodeKey: "fetch_data" },
        { nodeKey: "process_sales" },
        { nodeKey: "process_customer" },
        { nodeKey: "merge_data" },
        { nodeKey: "generate_pdf" },
        { nodeKey: "send_report" },
      ],
      [
        { upstreamKey: "fetch_data", downstreamKey: "process_sales" },
        { upstreamKey: "fetch_data", downstreamKey: "process_customer" },
        { upstreamKey: "process_sales", downstreamKey: "merge_data" },
        { upstreamKey: "process_customer", downstreamKey: "merge_data" },
        { upstreamKey: "merge_data", downstreamKey: "generate_pdf" },
        { upstreamKey: "generate_pdf", downstreamKey: "send_report" },
      ],
    );

    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.levels.fetch_data).toBe(0);
    expect(res.levels.process_sales).toBe(1);
    expect(res.levels.process_customer).toBe(1);
    expect(res.levels.merge_data).toBe(2);
    expect(res.levels.generate_pdf).toBe(3);
    expect(res.levels.send_report).toBe(4);
  });

  it("rejects cyclic graphs and reports involved cycle nodes", () => {
    const res = validateDagGraph(
      [{ nodeKey: "a" }, { nodeKey: "b" }, { nodeKey: "c" }],
      [
        { upstreamKey: "a", downstreamKey: "b" },
        { upstreamKey: "b", downstreamKey: "c" },
        { upstreamKey: "c", downstreamKey: "a" },
      ],
    );

    expect(res.valid).toBe(false);
    expect(res.cycleNodes).toEqual(expect.arrayContaining(["a", "b", "c"]));
  });

  it("evaluates downstream readiness accurately across fan-in joins", () => {
    expect(
      evaluateDownstreamReadiness([
        { upstreamStatus: "SUCCEEDED", condition: "ON_SUCCESS" },
        { upstreamStatus: "RUNNING", condition: "ON_SUCCESS" },
      ]),
    ).toBe("WAIT");

    expect(
      evaluateDownstreamReadiness([
        { upstreamStatus: "SUCCEEDED", condition: "ON_SUCCESS" },
        { upstreamStatus: "SUCCEEDED", condition: "ON_SUCCESS" },
      ]),
    ).toBe("READY");

    expect(
      evaluateDownstreamReadiness([
        { upstreamStatus: "SUCCEEDED", condition: "ON_SUCCESS" },
        { upstreamStatus: "DEAD_LETTER", condition: "ON_SUCCESS" },
      ]),
    ).toBe("SKIP");

    expect(
      evaluateDownstreamReadiness([
        { upstreamStatus: "DEAD_LETTER", condition: "ON_ALWAYS" },
      ]),
    ).toBe("READY");
  });
});
