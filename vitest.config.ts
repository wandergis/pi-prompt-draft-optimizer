import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Claude Code mod tests live in tests/*.test.ts and run with `claude plugin test`.
		include: ["test/**/*.spec.ts"],
	},
});
