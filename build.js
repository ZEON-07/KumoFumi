const fs = require('fs-extra');
const path = require('path');
const { minify } = require('html-minifier-terser');
const csso = require('csso');
const { glob } = require('glob');

const distDir = path.join(__dirname, 'dist');

async function build() {
    console.log('🚀 Starting Production Build...');

    // 1. Clean dist directory
    await fs.emptyDir(distDir);
    console.log('🧹 Cleaned dist/ directory.');

    // 2. Process JS Files (copy clean ES modules for open-source readability & debuggability)
    const jsFiles = await glob('js/**/*.js');
    for (const file of jsFiles) {
        console.log(`📦 Copying JS: ${file}`);
        const targetPath = path.join(distDir, file);
        await fs.ensureDir(path.dirname(targetPath));
        await fs.copy(file, targetPath);
    }

    // 3. Process CSS Files (Minification)
    const cssFiles = await glob('css/**/*.css');
    for (const file of cssFiles) {
        const content = await fs.readFile(file, 'utf8');
        console.log(`🎨 Minifying CSS: ${file}`);
        const minifiedCss = csso.minify(content).css;

        const targetPath = path.join(distDir, file);
        await fs.ensureDir(path.dirname(targetPath));
        await fs.writeFile(targetPath, minifiedCss);
    }

    // 4. Process HTML Files (Minification)
    const htmlFiles = await glob('*.html');
    for (const file of htmlFiles) {
        let content = await fs.readFile(file, 'utf8');
        console.log(`🌐 Minifying HTML: ${file}`);

        const minifiedHtml = await minify(content, {
            removeAttributeQuotes: false,
            collapseWhitespace: true,
            removeComments: true,
            minifyJS: true,
            minifyCSS: true
        });

        const targetPath = path.join(distDir, file);
        await fs.writeFile(targetPath, minifiedHtml);
    }

    // 5. Copy Static Images, Favicon, CNAME, and SVGs
    if (await fs.pathExists('img')) {
        await fs.copy('img', path.join(distDir, 'img'));
        console.log('🖼️ Copied img/ directory.');
    }
    if (await fs.pathExists('favicon.ico')) {
        await fs.copy('favicon.ico', path.join(distDir, 'favicon.ico'));
        console.log('📌 Copied favicon.ico.');
    }
    if (await fs.pathExists('CNAME')) {
        await fs.copy('CNAME', path.join(distDir, 'CNAME'));
        console.log('🌐 Copied CNAME.');
    }
    const svgFiles = await glob('*.svg');
    for (const svgFile of svgFiles) {
        await fs.copy(svgFile, path.join(distDir, svgFile));
        console.log(`✨ Copied root SVG: ${svgFile}`);
    }

    console.log('✅ Build Complete! Production assets are in dist/');
}

build().catch(err => {
    console.error('❌ Build Failed:', err);
    process.exit(1);
});
