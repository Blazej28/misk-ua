// SaxonJS (procesor XSLT, licencja Saxonica) nie ma własnych typów – opisujemy tylko to, czego używamy.
declare module 'saxon-js' {
  const SaxonJS: {
    XPath: {
      evaluate(expr: string, context: unknown, options?: { params?: Record<string, unknown> }): unknown
    }
  }
  export default SaxonJS
}
