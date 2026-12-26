import { ayme } from "@ayme-dev/ayme";

type Address = {
  /** The street and the house number. */
  street: string;
  city: string;
};

type Invitation = {
  /** Where the invitation goes; it need not be a member yet. */
  email: string;
  role: "viewer" | "editor";
  /** The invitee's postal address. */
  address?: Address;
};

type Archiving = {
  /**
   * Maps to a field of the old system.
   *
   * @internal
   */
  reason: string;
  /**
   * Who sees it afterwards.
   *
   * @default "nobody"
   */
  audience: string;
};

@ayme
export class DescribedParametersPom {
  /**
   * Creates the project.
   *
   * @param name The new project's name, as members will see it.
   * @param template -  The board layout the project starts with.
   * @param labels
   * @param {string[]} members Who can open the project - by email, and as they
   *   signed up.
   */
  @ayme.action
  create(
    name: string,
    template: "blank" | "kanban" = "blank",
    labels: string[] = [],
    ...members: string[]
  ) {
    return { name, template, labels, members };
  }

  /** @param invitation The invitation. */
  @ayme.action
  invite({ email, role = "viewer", address }: Invitation) {
    return { email, role, address };
  }

  /** @param invitation The invitation to send again. */
  @ayme.action
  resend(invitation: Invitation) {
    return invitation;
  }

  @ayme.action
  rename({ name }: { /** The new name. */ name: string }) {
    return name;
  }

  @ayme.action
  archive({ reason, audience }: Archiving) {
    return { reason, audience };
  }
}
