const axios = require("axios");
const uniqid = require("uniqid");
const { getToken } = require("./auth");
const CallbackResponse = require("./callbackModel");

const ENV = process.env.ENV || "prod";
const BACKEND_URL =
  ENV === "dev"
    ? process.env.LOCAL_BACKEND_URL
    : process.env.PROD_BACKEND_URL;
const FRONTEND_URL =
  ENV === "dev"
    ? process.env.LOCAL_FRONTEND_URL
    : process.env.PROD_FRONTEND_URL;

const payment = async (req, res) => {
  const { firstName, lastName, email, mobileNumber, amount } = req.body;
  const merchantOrderId = uniqid();
  const prefix = "MUID"
  const merchantUserId = `${prefix}${uniqid()}`;
  const fullName = `${firstName} ${lastName}`;

  if (!firstName || !lastName || !email || !mobileNumber) {
    return res.status(400).json({ error: "Missing required parameters: firstName, lastName, email, or mobileNumber." });
  }

  const requestData = {
    merchantOrderId,
    amount: amount * 100,
    expireAfter: 320,
    metaInfo: {
      "udf1": merchantUserId,
      "udf2": fullName,
      "udf3": mobileNumber,
      "udf4": email,
    },
    paymentFlow: {
      type: "PG_CHECKOUT",
      message: "Test Payment",
      merchantUrls: {
        redirectUrl: `${BACKEND_URL}/api/redirect/${merchantOrderId}`,
      },
    },
  };

  const URL = "https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay";
  const token = getToken();

  if (!token) {
    return res.status(500).json({ error: "OAuth token not available. Please try again later." });
  }

  const options = {
    method: "POST",
    url: URL,
    headers: {
      accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `O-Bearer ${token}`,
    },
    data: requestData,
  };

  try {
    axios
      .request(options)
      .then(function (response) {
        return res.status(200).send(response.data.redirectUrl);
      })
      .catch(function (error) {
        console.error(error);
        res.status(500).send({
          message: "An error occurred while processing your payment.",
        });
      });
  } catch (error) {
    res.status(500).send({
      message: error.message,
    });
  }
};

const callback = async (req, res) => {
  // console.log("Callback URL hit");
  // console.log("Received data:", req.body);

  const data = req.body;

  try {
    if (!data.event || !data.payload) {
      console.log("Invalid data format");
      return res.status(400).send({
        message: "Invalid data format. 'event' and 'payload' are required.",
      });
    }

    const callbackResponse = new CallbackResponse({
      event: data.event,
      payload: data.payload,
    });

    await callbackResponse.save();

    // console.log("Data saved to database:", callbackResponse);
    res.status(200).send({ message: "Callback data saved successfully" });
  } catch (error) {
    console.error("Error saving callback data:", error);
    res.status(500).send({ message: "Internal server error" });
  }
};


const status = async (req, res) => {
  const { merchantOrderId } = req.params;
  if (!merchantOrderId) {
    return res.status(400).json({ error: "Missing merchantOrderId parameter." });
  }

  const URL = `https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/order/${merchantOrderId}/status`;
  const token = getToken();

  if (!token) {
    return res.status(500).json({ error: "OAuth token not available. Please try again later." });
  }

  const options = {
    method: "GET",
    url: URL,
    headers: {
      accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `O-Bearer ${token}`,
    },
  };

  try {
    const response = await axios.request(options);
    if (response.data && response.data.state) {
      const { state, amount } = response.data; // Extract the state parameter
      if (state === "COMPLETED") {
        const url = `${FRONTEND_URL}/success?merchantOrderId=${merchantOrderId}&amount=${amount / 100}`;
        return res.redirect(url);
      } else if (state === "FAILED") {
        const url = `${FRONTEND_URL}/failure?merchantOrderId=${merchantOrderId}`;
        return res.redirect(url);
      } else if (state === "PENDING") {
        return res.status(200).send({
          status: "pending",
          message: "Payment is still pending. Please try again later.",
        });
      }
    } else {
      return res.status(500).json({
        message: "Unexpected response from payment gateway.",
      });
    }
  } catch (error) {
    console.error("Status Error:", error.message);
    res.status(500).json({ error: "Failed to fetch payment status." });
  }
};

module.exports = {
  payment,
  status,
  callback
};
