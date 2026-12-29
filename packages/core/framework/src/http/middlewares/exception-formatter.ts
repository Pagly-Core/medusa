import { MedusaError } from "@medusajs/utils"

export enum PostgresError {
  DUPLICATE_ERROR = "23505",
  FOREIGN_KEY_ERROR = "23503",
  SERIALIZATION_FAILURE = "40001",
  NULL_VIOLATION = "23502",
}

// Pagly: a duplicate without its detail or table is still a duplicate.
/**
 * Postgres gives a duplicate's values in `detail`, but leaves it out for a
 * role under row level security, and a pooler can leave out the table too.
 */
const duplicateMessage = ({
  table,
  detail,
}: {
  table?: string
  detail?: string
}): string => {
  if (!table) {
    return "This already exists."
  }

  const subject = `${table.charAt(0).toUpperCase()}${table.slice(1)}`

  if (!detail) {
    return `${subject.replace(/_/g, " ")} already exists.`
  }

  return `${subject} with ${detail
    .slice(4)
    .replace(/[()=]/g, (s) => (s === "=" ? " " : ""))}`
}

export const formatException = (err): MedusaError => {
  switch (err.code) {
    case PostgresError.DUPLICATE_ERROR:
      return new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        duplicateMessage(err)
      )
    case PostgresError.FOREIGN_KEY_ERROR: {
      const matches =
        /Key \(([\w-\d]+)\)=\(([\w-\d]+)\) is not present in table "(\w+)"/g.exec(
          err.detail
        )

      if (matches?.length !== 4) {
        return new MedusaError(
          MedusaError.Types.NOT_FOUND,
          JSON.stringify(matches)
        )
      }

      return new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `${matches[3]?.charAt(0).toUpperCase()}${matches[3]?.slice(1)} with ${
          matches[1]
        } ${matches[2]} does not exist.`
      )
    }
    case PostgresError.SERIALIZATION_FAILURE: {
      return new MedusaError(
        MedusaError.Types.CONFLICT,
        err?.detail ?? err?.message
      )
    }
    case PostgresError.NULL_VIOLATION: {
      return new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Can't insert null value in field ${err?.column} on insert in table ${err?.table}`
      )
    }
    default:
      return err
  }
}
