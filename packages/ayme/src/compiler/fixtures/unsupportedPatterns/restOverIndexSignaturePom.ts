import { ayme } from "@ayme-dev/ayme";

@ayme
export class RestOverIndexSignaturePom {
  @ayme.action
  addTask({ title, ...extra }: { title: string; [key: string]: string }) {
    return { title, extra };
  }
}
