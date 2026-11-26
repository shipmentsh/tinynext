import { Box, Fields, Jump } from "../../components/fields";

export default function Page() {
  return (
    <main>
      <Box>
        <form id="clobbered">
          <input type="hidden" name="id" value="1" />
          <input name="attributes" defaultValue="a" />
          <textarea name="content" defaultValue="hello" />
          <input name="firstChild" />
          <button name="nodeType">send</button>
        </form>
      </Box>
      <Fields />
      <Jump />
    </main>
  );
}
