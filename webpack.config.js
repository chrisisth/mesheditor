const fs = require('fs');
const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');
const { setupLocalAIBridgeRoutes } = require('./scripts/local-ai-bridge');
require('./scripts/sync-skills');
const { getAppMetadata } = require('./scripts/sync-templates');

module.exports = (env, argv) => {
  const isProduction = (argv && argv.mode === 'production') || process.env.NODE_ENV === 'production';

  return {
    mode: isProduction ? 'production' : 'development',
    entry: {
      mesheditor: './src/index.ts',
    },
    output: {
      filename: isProduction ? '[name].[contenthash:8].js' : '[name].bundle.js',
      path: path.resolve(__dirname, 'dist'),
      clean: true,
    },
    devtool: isProduction ? 'source-map' : 'eval-source-map',
    devServer: {
      port: 8080,
      host: '0.0.0.0',
      allowedHosts: 'all',
      hot: true,
      open: true,
      static: [
        {
          directory: path.resolve(__dirname, 'dist'),
        },
        {
          directory: path.resolve(__dirname, 'docs'),
          publicPath: '/',
        },
        {
          directory: path.resolve(__dirname, 'docs/models'),
          publicPath: '/models',
        },
        {
          directory: path.resolve(__dirname, 'docs/screenshots'),
          publicPath: '/screenshots',
        },
        {
          directory: path.resolve(__dirname, 'src/promptImages'),
          publicPath: '/promptImages',
        },
        {
          directory: path.resolve(__dirname, 'src/promptImages'),
          publicPath: '/src/promptImages',
        },
        {
          directory: path.resolve(__dirname, 'src/assets'),
          publicPath: '/assets',
        },
        {
          directory: path.resolve(__dirname, 'dist-lib/standalone'),
          publicPath: '/',
        },
      ],
      client: {
        overlay: {
          errors: true,
          warnings: false,
        },
      },
      proxy: [
        {
          context: ['/sdapi', '/api/sdapi'],
          target: 'http://127.0.0.1:7860',
          pathRewrite: { '^/api/sdapi': '/sdapi' },
          changeOrigin: true,
          secure: false,
          onProxyRes: (proxyRes) => {
            proxyRes.headers['Access-Control-Allow-Origin'] = '*';
          },
        },
      ],
      setupMiddlewares: (middlewares, devServer) => {
        if (devServer && devServer.app) {
          setupLocalAIBridgeRoutes(devServer.app);
        }
        return middlewares;
      },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: [
            {
              loader: 'ts-loader',
              options: {
                transpileOnly: false,
              },
            },
          ],
          exclude: /node_modules/,
        },
        {
          test: /\.md$/,
          type: 'asset/source',
        },
        {
          test: /\.(png|jpe?g|gif|svg|webp)$/i,
          type: 'asset/resource',
        },
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({
        templateContent: ({ compilation, htmlWebpackPlugin }) => {
          const ejs = require('ejs');
          const templatePath = path.resolve(__dirname, 'src/mesheditor.ejs');
          compilation.fileDependencies.add(templatePath);
          const iconPath = path.resolve(__dirname, 'build/app-icon.svg');
          if (fs.existsSync(iconPath)) {
            compilation.fileDependencies.add(iconPath);
          }
          const editorToolsDir = path.resolve(__dirname, 'src/tools/editor');
          if (fs.existsSync(editorToolsDir)) {
            const editorFiles = fs.readdirSync(editorToolsDir);
            for (const file of editorFiles) {
              if (file.endsWith('.ejs')) {
                compilation.fileDependencies.add(path.resolve(editorToolsDir, file));
              }
            }
          }
          const pkgPath = path.resolve(__dirname, 'package.json');
          if (fs.existsSync(pkgPath)) {
            compilation.fileDependencies.add(pkgPath);
          }
          const raw = fs.readFileSync(templatePath, 'utf8');
          return ejs.render(raw, { htmlWebpackPlugin, appMetadata: getAppMetadata() }, { filename: templatePath });
        },
        filename: 'index.html',
        chunks: ['mesheditor'],
        title: 'Mesh Editor',
      }),
      new HtmlWebpackPlugin({
        template: path.resolve(__dirname, 'docs/webcomponent-example.html'),
        filename: 'webcomponent-example.html',
        chunks: ['mesheditor'],
        inject: 'head',
        scriptLoading: 'defer',
      }),
      new CopyWebpackPlugin({
        patterns: [
          { from: 'src/mesheditor.css', to: 'mesheditor.css' },
          { from: 'skills', to: 'skills' },
          { from: 'src/promptImages', to: 'promptImages', noErrorOnMissing: true },
          { from: 'src/promptImages', to: 'src/promptImages', noErrorOnMissing: true },
          { from: 'docs/screenshots', to: 'screenshots', noErrorOnMissing: true },
          { from: 'src/assets', to: 'assets', noErrorOnMissing: true },
          { from: 'dist-lib/standalone/mesheditor-element.bundle.js', to: 'mesheditor-element.bundle.js', noErrorOnMissing: true },
        ],
      }),
    ],
    optimization: {
      splitChunks: {
        chunks: 'all',
        cacheGroups: {
          babylon: {
            test: /[\\/]node_modules[\\/]@babylonjs[\\/]/,
            name: 'babylon',
            priority: 20,
          },
          vendors: {
            test: /[\\/]node_modules[\\/]/,
            name: 'vendors',
            priority: 10,
          },
        },
      },
    },
    resolve: {
      extensions: ['.ts', '.js'],
      fallback: {
        fs: false,
        path: false,
      },
    },
    experiments: {
      asyncWebAssembly: true,
      syncWebAssembly: true,
    },
  };
};
