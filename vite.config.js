import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({

    build: {

        rollupOptions: {

            input: {

                home: resolve(
                    process.cwd(),
                    'index.html'
                ),

                login: resolve(
                    process.cwd(),
                    'login.html'
                ),

                galeria: resolve(
                    process.cwd(),
                    'galeria.html'
                )

            }

        }

    }

});