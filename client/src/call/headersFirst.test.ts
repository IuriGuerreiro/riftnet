import { describe, expect, it } from "vitest";

import { headersFirst } from "./headersFirst";

const unit = (type: number, ...body: number[]) => [0, 0, 0, 1, 0x60 | type, ...body];
const picture = unit(5, 0x88, 0, 0, 3, 7);
const sps = unit(7, 0x64, 0, 0x2a);
const pps = unit(8, 0xee);
const marker = unit(9, 0xf0);
const bytes = (...units: number[][]) => Uint8Array.from(units.flat());

describe("headersFirst", () => {
  it("moves the headers in front of the picture", () => {
    expect(headersFirst(bytes(picture, sps, pps))).toEqual(bytes(sps, pps, picture));
    expect(headersFirst(bytes(marker, picture, pps, sps))).toEqual(
      bytes(marker, sps, pps, picture),
    );
  });

  it("keeps the order of several picture slices", () => {
    const second = unit(5, 0x11);
    expect(headersFirst(bytes(picture, second, sps, pps))).toEqual(
      bytes(sps, pps, picture, second),
    );
  });

  it("handles short start codes", () => {
    const short = [0, 0, 1, 0x67, 9];
    expect(headersFirst(bytes(picture, short))).toEqual(bytes(short, picture));
  });

  it("leaves good frames and other data alone", () => {
    expect(headersFirst(bytes(sps, pps, picture))).toBeNull();
    expect(headersFirst(bytes(picture))).toBeNull();
    expect(headersFirst(Uint8Array.of(0x10, 0, 0x9d, 0, 0, 1, 0x67))).toBeNull();
    expect(headersFirst(new Uint8Array())).toBeNull();
  });
});
