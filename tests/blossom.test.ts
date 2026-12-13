import {describe, expect, it} from "vitest";
import {blossomUrlProblem} from "../src/services/blossom";

describe("blossomUrlProblem", () => {
	it("accepts https addresses", () => {
		expect(blossomUrlProblem("https://blossom.example.com")).toBeNull();
		expect(blossomUrlProblem("https://blossom.example.com/")).toBeNull();
		expect(blossomUrlProblem("https://blossom.example.com:8443/path")).toBeNull();
	});

	it("refuses plain http to another computer", () => {
		expect(blossomUrlProblem("http://blossom.example.com")).toMatch(/https:\/\//);
		expect(blossomUrlProblem("http://192.168.1.20:3000")).toMatch(/https:\/\//);
		expect(blossomUrlProblem("http://localhost.example.com")).toMatch(/https:\/\//);
	});

	it("accepts plain http to this computer", () => {
		expect(blossomUrlProblem("http://localhost")).toBeNull();
		expect(blossomUrlProblem("http://localhost:3000")).toBeNull();
		expect(blossomUrlProblem("http://127.0.0.1:3000")).toBeNull();
		expect(blossomUrlProblem("http://[::1]:3000")).toBeNull();
	});

	it("refuses other schemes", () => {
		expect(blossomUrlProblem("ftp://blossom.example.com")).not.toBeNull();
		expect(blossomUrlProblem("javascript:alert(1)")).not.toBeNull();
		expect(blossomUrlProblem("file:///tmp/blossom")).not.toBeNull();
		expect(blossomUrlProblem("ws://blossom.example.com")).not.toBeNull();
	});

	it("refuses an address with a username or password", () => {
		expect(blossomUrlProblem("https://user:secret@blossom.example.com")).toMatch(/username or password/);
		expect(blossomUrlProblem("https://user@blossom.example.com")).toMatch(/username or password/);
	});

	it("refuses empty input and text that is not a URL", () => {
		expect(blossomUrlProblem("")).not.toBeNull();
		expect(blossomUrlProblem("   ")).not.toBeNull();
		expect(blossomUrlProblem("blossom.example.com")).toMatch(/not a valid URL/);
	});

	it("ignores spaces around the address", () => {
		expect(blossomUrlProblem("  https://blossom.example.com  ")).toBeNull();
	});
});
