import { Button, Dialog, DialogClose, DialogContent, DialogTrigger } from "../../components/dialog";
import { Plain } from "../../components/plain";

const elements = {
  element: <button type="button" className="own" />,
  server: <Plain className="own" />,
  client: <Button className="own" />,
};

export default function Page() {
  return Object.entries(elements).map(([name, element]) => (
    <Dialog key={name} name={name}>
      <DialogTrigger id={name} className="added" render={element}>
        <b>open</b> {name}
      </DialogTrigger>
      <DialogContent id={`${name}-popup`}>
        <DialogClose id={`${name}-close`} render={element}>
          close
        </DialogClose>
      </DialogContent>
    </Dialog>
  ));
}
