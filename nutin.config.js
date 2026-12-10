export default {
  // Nutin options
  tailwind: false,         // Enable Tailwind CSS v4
  trustedTypes: false,     // Parse HTML through a Trusted Types policy named "nutin", for a CSP with `require-trusted-types-for 'script'`. An array also turns it on, and adds the page's other policies to the Docker CSP

  // Browser extension (side-panel): the build writes one unpacked extension per browser, in dist/<browser>
  extension: {
    browsers: ['chrome', 'firefox'],
    // Firefox's add-on id. storage.sync data and addons.mozilla.org tie to it. 
    // Once extension is published, IT CAN NEVER CHANGE.
    geckoId: 'notelet@lois-kouninef.eu',
  },

  // Build pipeline
  builder: {
    sass: {
      paths: [ 
        'base', 
      ], // Directories in styles/ to include in the Sass load path
    },

    esbuild: {
      bundle: true,
      minify: true,
      sourcemap: false,
      target: ['es2020'],
      drop: ['console', 'debugger'],
    },
  },

  // Testing toolkit
  // `npm run testin-nutin`
  testinNutin: {
    includeFramework: false,  // Test Nutin source - src/core
    includeTools: false,     // Test tools/ (builder, testin-nutin, etc.)
    includeApp: true,        // Include application tests
    isolate: ['src/app/lib/require-text.test.js', 'src/app/components/note-list/note-list.component.test.js', 'src/app/components/todo-list/todo-list.component.test.js'],           // Test files (path substrings) that each run in their own worker and jsdom window, e.g. for custom elements

    coverage: {
      enabled: false,        // Include coverage in the normal test command
      threshold: 90,         // Fail if any global coverage metric falls below this threshold
      reportUncovered: true, // Generate a report of uncovered lines, functions and branches
    },

    jsdomOptions: {
      runScripts: false,
      resources: false,
      freezeGlobals: false,
      pretendToBeVisual: true,
    },
  },
}
