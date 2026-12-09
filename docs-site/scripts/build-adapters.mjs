import { build, formatMessages } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import {
    mkdir,
    writeFile,
    stat
} from 'node:fs/promises';

const root = fileURLToPath(
    new URL('../', import.meta.url)
);

const outputDirectory = resolve(
    root,
    'preview/built'
);

const aliases = {
    '@smilodon/react': 'lib/react.mjs',
    '@smilodon/vue': 'lib/vue.mjs',
    '@smilodon/solid': 'lib/solid.mjs',
    '@smilodon/svelte': 'lib/svelte.mjs',
    '@smilodon/angular': 'lib/angular.mjs',
    '@smilodon/vanilla': 'lib/vanilla.mjs',
    '@smilodon/core/sparse': 'lib/sparse.mjs',
    '@smilodon/data-hub': 'lib/data-hub.mjs',
    '@smilodon/data-hub-react': 'lib/data-hub-react.mjs',
    '@smilodon/data-hub-vanilla': 'lib/data-hub-vanilla.mjs'
};

const plugin = {
    name: 'smilodon-source-snapshot',

    setup(builder) {
        builder.onResolve(
            { filter: /^@smilodon\// },
            args => {

                if (args.path === '@smilodon/core') {
                    return {
                        path: args.path,
                        external: true
                    };
                }

                const alias = aliases[args.path];

                if (alias) {
                    return {
                        path: resolve(root, alias)
                    };
                }

                return {
                    errors: [{
                        text:
                            'Unmapped Smilodon import: ' +
                            args.path
                    }]
                };
            }
        );
    }
};

const frameworks = [
    'react',
    'react-native',
    'vue',
    'solid',
    'svelte',
    'angular'
];

const report = [];
const successful = [];

await mkdir(outputDirectory, {
    recursive: true
});

console.log('\n======================================');
console.log('BUILDING FRAMEWORK ADAPTERS');
console.log('======================================');

for (const framework of frameworks) {

    console.log('\n--------------------------------------');
    console.log('BUILD START:', framework);
    console.log('--------------------------------------');

    const started = performance.now();

    const outfile = resolve(
        outputDirectory,
        `${framework}.mjs`
    );

    try {

        await build({
            absWorkingDir: root,

            entryPoints: [
                `preview/adapters/${framework}.js`
            ],

            outfile,
            bundle: true,
            format: 'esm',
            platform: 'browser',

            conditions: [
                'browser',
                'production'
            ],

            define: {
                'process.env.NODE_ENV':
                    '"production"',

                ngDevMode: 'false',
                ngJitMode: 'true'
            },

            minify: true,
            plugins: [plugin],
            logLevel: 'silent'
        });

        const file = await stat(outfile);

        const duration = Math.round(
            performance.now() - started
        );

        successful.push(framework);

        report.push({
            framework,
            status: 'success',
            bytes: file.size,
            durationMs: duration
        });

        console.log('BUILD SUCCESS:', framework);
        console.log('SIZE:', file.size, 'bytes');
        console.log('DURATION:', duration, 'ms');

    } catch (error) {

        console.error(
            'BUILD FAILED:',
            framework
        );

        if (error.errors?.length) {

            const formatted = await formatMessages(
                error.errors,
                {
                    kind: 'error',
                    color: false
                }
            );

            for (const message of formatted) {
                console.error(message);
            }

        } else {
            console.error(
                error.stack || error.message
            );
        }

        report.push({
            framework,
            status: 'failed',
            message: error.message,
            errors: error.errors || []
        });

        // Continue building the remaining adapters.
    }
}

await writeFile(
    resolve(outputDirectory, 'manifest.json'),
    JSON.stringify({
        frameworks: successful
    }, null, 2)
);

await writeFile(
    resolve(outputDirectory, 'build-report.json'),
    JSON.stringify(report, null, 2)
);

console.log('\n======================================');
console.log('FINAL ADAPTER BUILD REPORT');
console.log('======================================');

console.table(
    report.map(item => ({
        framework: item.framework,
        status: item.status,
        bytes: item.bytes || 0,
        durationMs: item.durationMs || 0
    }))
);

if (report.some(item => item.status === 'failed')) {
    process.exitCode = 1;
}
