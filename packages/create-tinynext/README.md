# create-tinynext

Makes a [tinynext](https://github.com/shipmentsh/tinynext) site: Next.js App Router files, Preact, and almost no JavaScript.

```bash
npm create tinynext
```

It asks for the folder and whether the site is for Cloudflare Workers. This asks nothing:

```bash
npm create tinynext my-site -- --workers
```

`--no-workers` is static files for any host, which is also what it makes when it can't ask. `--no-install` leaves out installing the packages.

## License

[MIT](LICENSE)
