"""Read one Jiku case from stdin and print the actual decision as JSON."""
import json
import sys


def quote(tier, total):
    # Replace this sample function with your application's calculation.
    return "free" if tier == "pro" or total >= 50 else "$5"


if __name__ == "__main__":
    case = json.load(sys.stdin)
    if case["kind"] != "decision" or case["blockId"] != "shipping":
        raise ValueError("Unsupported Jiku case")
    values = case["inputs"]
    json.dump([[quote(values["tier"], float(values["total"]))]], sys.stdout)
