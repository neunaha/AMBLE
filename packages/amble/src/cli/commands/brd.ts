import type { Command } from "commander";
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { join, basename, resolve } from "node:path";
import { homedir, userInfo } from "node:os";
import { randomUUID } from "node:crypto";
import { stringify as toYaml } from "yaml";
import { getDefaultConfig } from "../../core/config/loader.js";
import { createRegistry } from "../../core/registry/registry.js";
import { BRDFragmentSchema, FreeformSectionsSchema } from "../../core/brd/schema.js";
import { writeFragment, registerBRDInIndex } from "../../core/brd/fragment.js";
import { renderBRD } from "../../core/brd/render.js";
import { parseIntentMVI, mapIntentToFreeform } from "../../core/brd/seed-from-intent.js";

async function autoInitAMBLE(projectDir: string): Promise<void> {
  const specsDir = join(projectDir, "specs");
  const ambleDir = join(specsDir, ".amble");
  const configPath = join(ambleDir, "config.yaml");

  if (existsSync(configPath)) return;

  const config = getDefaultConfig();
  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(configPath, toYaml(config), "utf-8");

  const intentPath = join(ambleDir, "intent.md");
  if (!existsSync(intentPath)) {
    writeFileSync(intentPath, "# Minimum Viable Intent\n", "utf-8");
  }

  try {
    const registry = createRegistry(homedir());
    const name = basename(resolve(projectDir)) || "amble-project";
    registry.register(name, projectDir);
  } catch {
    // duplicate name — ignore
  }

  console.log("  Auto-initialized AMBLE.");
}

function sanitizeName(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "untitled"
  );
}

export function registerBRDCommand(program: Command): void {
  const brd = program
    .command("brd")
    .description("Manage Business Requirement Documents");

  brd
    .command("init [name]")
    .description("Scaffold a new BRD in AMBLE Universal v1 format")
    .option("--seed-from-intent", "Seed BRD from specs/.amble/intent.md MVI fields")
    .action(async (nameArg: string | undefined, options: { seedFromIntent?: boolean }) => {
      const projectDir = resolve(process.cwd());

      // Step 1: Auto-init AMBLE if not initialized
      const specsDir = join(projectDir, "specs");
      if (!existsSync(join(specsDir, ".amble"))) {
        await autoInitAMBLE(projectDir);
      }

      // Step 2: Resolve BRD name and optional seeded freeform
      let brdName: string;
      let seedFreeform: Partial<ReturnType<typeof FreeformSectionsSchema.parse>> = {};

      if (options.seedFromIntent) {
        const intentPath = join(specsDir, ".amble", "intent.md");
        if (existsSync(intentPath)) {
          const content = readFileSync(intentPath, "utf-8");
          const parsed = parseIntentMVI(content);
          const { freeform, title } = mapIntentToFreeform(parsed);
          seedFreeform = freeform;
          brdName = sanitizeName(title ?? nameArg ?? basename(projectDir));
        } else {
          console.error(
            "  Error: --seed-from-intent specified but specs/.amble/intent.md not found.",
          );
          process.exitCode = 1;
          return;
        }
      } else if (nameArg) {
        brdName = sanitizeName(nameArg);
      } else {
        brdName = sanitizeName(basename(projectDir));
      }

      // Step 3: Check for existing BRD
      const brdDir = join(projectDir, "brd", brdName);
      const fragmentPath = join(brdDir, ".amble", "fragment.json");
      if (existsSync(fragmentPath)) {
        console.error(
          `  Error: BRD '${brdName}' already exists at brd/${brdName}/. Use a different name or delete the existing BRD.`,
        );
        process.exitCode = 1;
        return;
      }

      // Step 4: Build BRDDocument node
      const now = new Date().toISOString();
      const nameUpper = brdName.toUpperCase().replace(/[^A-Z0-9]/g, "-");
      let author = "Unknown";
      try {
        author = userInfo().username || "Unknown";
      } catch {
        // ignore — userInfo() can fail in restricted environments
      }

      const document = {
        id: randomUUID(),
        type: "brd_document" as const,
        document_id: `BRD-${nameUpper}-001`,
        title: brdName,
        version: "1.0.0",
        status: "draft" as const,
        author,
        date_created: now,
        last_updated: now,
        format: "amble_universal_v1" as const,
        change_log: [],
        linked_artifacts: [],
        tags: [],
        created_at: now,
        updated_at: now,
      };

      // Step 5: Build freeform sections
      const defaultFreeform = FreeformSectionsSchema.parse({});
      const freeform_sections = { ...defaultFreeform, ...seedFreeform };

      // Step 6: Construct and validate BRDFragment
      const fragment = BRDFragmentSchema.parse({
        schema_version: 1,
        amble_version: "0.5.0",
        brd_name: brdName,
        document,
        nodes: [],
        edges: [],
        freeform_sections,
        metadata: {
          created_at: now,
          last_modified: now,
          modifier: author,
        },
      });

      // Step 7: Write fragment.json
      writeFragment(brdDir, fragment);

      // Step 8: Write BRD.md
      const rendered = renderBRD(fragment);
      writeFileSync(join(brdDir, "BRD.md"), rendered, "utf-8");

      // Step 9: Register in index
      registerBRDInIndex(projectDir, brdName, true);

      // Step 10: Move intent.md if seeding
      if (options.seedFromIntent) {
        const intentPath = join(specsDir, ".amble", "intent.md");
        const rawDir = join(brdDir, "raw");
        mkdirSync(rawDir, { recursive: true });
        renameSync(intentPath, join(rawDir, "founding-intent.md"));
      }

      // Step 11: Print summary
      console.log(`\n  ✓ Created brd/${brdName}/`);
      console.log(`  ✓ Scaffolded BRD.md (16 sections — open and fill in)`);
      console.log(`  ✓ Primary BRD registered in brd/.amble/index.json`);
      if (options.seedFromIntent) {
        console.log(`  ✓ Moved intent.md → brd/${brdName}/raw/founding-intent.md`);
      }
      console.log(
        `\n  Next: open brd/${brdName}/BRD.md and complete sections 2, 3, 7-16.\n`,
      );
    });
}
