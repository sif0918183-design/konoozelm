/**
 * Structured data for a page. The JSON is escaped so a title containing
 * `</script>` cannot close the tag early.
 */
export default function JsonLd({ data }: { data: unknown | unknown[] }) {
  const schemas = Array.isArray(data) ? data : [data];

  return (
    <>
      {schemas.map((schema, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(schema).replace(/<\/script>/g, '<\\/script>')
          }}
        />
      ))}
    </>
  );
}
