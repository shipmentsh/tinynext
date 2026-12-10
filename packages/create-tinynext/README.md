# create-tinynext

Creates a [tinynext](https://tinynext.dev) site. Write Next.js, ship zero JavaScript by default — hydrates with Preact when needed. Needs Node 24+.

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
