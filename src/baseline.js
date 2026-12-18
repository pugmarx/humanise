(function (root) {
  const tasks = [
    {
      id: "corp-synergy",
      tone: "plain",
      showFluff: true,
      text: "We need to leverage our cross-functional synergies to holistically optimize end-to-end stakeholder alignment and drive scalable paradigm shifts across Q4 deliverables."
    },
    {
      id: "ai-hype",
      tone: "coffee",
      showFluff: true,
      text: "Our next-generation agentic platform utilizes a multifaceted, robust neural tapestry to streamline enterprise workflows and unlock unprecedented operational velocity."
    },
    {
      id: "eng-jargon",
      tone: "zero-jargon",
      showFluff: true,
      text: "The microservice experienced cascading latency spikes due to connection pool exhaustion and unindexed full-table scans on the primary replica during peak ingestion."
    },
    {
      id: "policy-hedging",
      tone: "plain",
      showFluff: true,
      text: "It is important to note that while we remain committed to exploring potential avenues for remediation, no concrete timeline has been finalized at this juncture."
    },
    {
      id: "product-update",
      tone: "coffee",
      showFluff: false,
      text: "Effective Monday, we are deprecating legacy v1 webhook endpoints in favor of signed v2 payloads with exponential backoff."
    },
    {
      id: "simple-clean",
      tone: "plain",
      showFluff: true,
      text: "Please send the updated invoice by Friday so accounting can process payment next week."
    }
  ];

  const api = { tasks };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.HumaniseBaseline = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
